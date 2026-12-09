import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet,
  ScrollView, ActivityIndicator, Alert, Image, TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as ImagePicker from 'expo-image-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { useTheme } from '../../hooks/useTheme';
import { maintenanceText, useMaintenance } from '../../hooks/useMaintenance';
import { useT } from '../../hooks/useT';
import { StringKey } from '../../i18n/strings';
import { isOnline } from '../../utils/network';
import { analyzeAndSaveReport } from '../../services/reportSubmission';
import { ThemeColors } from '../../constants/theme';
import { ConcernType, RootStackParamList } from '../../types';
import { addDaysKey, formatPH, phDateKey } from '../../utils/phTime';
import { formatDateKey } from '../../utils/dates';

const CONCERNS: ConcernType[] = ['clogged_drainage', 'garbage_accumulation', 'polluted_waterway', 'illegal_dumping', 'other'];
import { useAppSelector, useAppDispatch } from '../../store/hooks';
import { upsertReport } from '../../store/reportsSlice';
import { watchLocation, CEBU_BARANGAYS, CebuBarangay } from '../../services/locationService';
import { analyzeWastePhoto, loadLocalModel } from '../../services/aiService';
import { appSettings } from '../../services/appSettings';
import { WasteKind, listKinds, shouldSuggestMorePhotos, wasteKindsInFrame } from '../../services/photoTips';
import { createReport, getReportsByUser } from '../../services/reportsService';
import { GeoLocation } from '../../types';
import { LocationSearchModal } from '../../components/common/LocationSearchModal';
import { precisionLabel } from '../../utils/locationPrecision';
import { MAX_UNCONFIRMED_PER_DAY, barangaysNear, locationUnconfirmed, searchedPlaceProblem, unconfirmedReportsToday } from '../../services/locationTrust';
import { BarangayChoice, BarangayPickerSheet } from '../../components/common/BarangayPickerSheet';
import { BackIcon, CameraIcon } from '../../components/common/TabIcons';
import { TrainingConsentModal } from '../../components/report/TrainingConsentModal';
import { getTrainingConsent, setTrainingConsent } from '../../services/trainingConsent';
import Svg, { Path, Circle, Rect } from 'react-native-svg';

type Nav = NativeStackNavigationProp<RootStackParamList>;

// Picture, analyze, report: the three things the reporter waits for.
const AI_STEPS: StringKey[] = ['report.step1', 'report.step2', 'report.step3'];

/** Live captures allowed per report. The first is the main photo the AI analyzes. */
const MAX_PHOTOS = 4;

export default function CitizenReportScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const navigation = useNavigation<Nav>();
  const dispatch = useAppDispatch();
  const { user } = useAppSelector((s) => s.auth);
  const maintenance = useMaintenance();
  const { t } = useT();
  const [photoUris, setPhotoUris] = useState<string[]>([]);
  const photoUri = photoUris[0] ?? null;
  const addPhoto = (uri: string) => setPhotoUris((p) => [...p, uri].slice(0, MAX_PHOTOS));
  // May the photos be used to train the AI? Asked after the first photo, remembered per account.
  const [trainingConsent, setTrainingConsentState] = useState<boolean | null>(null);
  const [askingConsent, setAskingConsent] = useState(false);
  const consentUid = useAppSelector((st) => st.auth.user?.uid);
  useEffect(() => {
    if (consentUid) getTrainingConsent(consentUid).then(setTrainingConsentState);
  }, [consentUid]);
  const answerConsent = (allowed: boolean) => {
    setTrainingConsentState(allowed);
    setAskingConsent(false);
    if (consentUid) setTrainingConsent(consentUid, allowed);
  };
  const removePhoto = (index: number) => setPhotoUris((p) => p.filter((_, i) => i !== index));

  // A quick on-device look at the main photo while the reporter fills in the form: if it shows
  // several kinds of waste, suggest a close-up photo of each. The report's own analysis still
  // runs on submit, as before.
  const mainPhoto = photoUris[0];
  const [frameKinds, setFrameKinds] = useState<WasteKind[]>([]);
  const [checkingPhoto, setCheckingPhoto] = useState(false);
  const [tipDismissed, setTipDismissed] = useState(false);
  const photoCheckRef = useRef<Promise<void> | null>(null);
  useEffect(() => {
    setFrameKinds([]);
    setTipDismissed(false);
    if (!mainPhoto || !appSettings().features.aiAnalysis) return undefined;
    let alive = true;
    setCheckingPhoto(true);
    photoCheckRef.current = analyzeWastePhoto(mainPhoto)
      .then((result) => { if (alive) setFrameKinds(wasteKindsInFrame(result)); })
      .catch(() => undefined)
      .finally(() => { if (alive) setCheckingPhoto(false); });
    return () => { alive = false; };
  }, [mainPhoto]);
  const suggestMore = !tipDismissed && shouldSuggestMorePhotos(frameKinds, photoUris.length, MAX_PHOTOS);
  const [location, setLocation] = useState<GeoLocation | null>(null);
  const [geoStatus, setGeoStatus] = useState<'detecting' | 'found' | 'manual' | 'error'>('detecting');
  // Opened by an official from a checkpoint inspection that found an issue: filled in for them.
  const params = useRoute<RouteProp<RootStackParamList, 'CitizenReport'>>().params;
  const [notes, setNotes] = useState(params?.notes ?? '');
  const [concernType, setConcernType] = useState<ConcernType>(params?.fromCheckpointId ? 'polluted_waterway' : 'garbage_accumulation');
  const [incidentDate, setIncidentDate] = useState(phDateKey());
  const [processing, setProcessing] = useState(false);
  const [aiStep, setAiStep] = useState(0);
  // Set while analysis runs; calling it stops waiting and files the report without AI.

  const [showSearch, setShowSearch] = useState(false);
  const promptTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopWatchRef = useRef<(() => void) | null>(null);
  const fallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gotFixRef = useRef(false);
  const pickedManuallyRef = useRef(false);
  // The barangay the reporter chose for this report (e.g. the waterway is just across the
  // boundary). GPS keeps refining the position, but the report goes to this barangay.
  const chosenBarangayRef = useRef<BarangayChoice | null>(null);
  const [pickingBarangay, setPickingBarangay] = useState(false);
  // The reporter's latest real GPS fix (kept even after the report point is locked).
  const [gpsFix, setGpsFix] = useState<GeoLocation | null>(null);
  // Once the photo is taken, the report point stays put: walking away
  // afterwards must not drag the waste location along with the phone.
  const lockedRef = useRef(false);
  // The reporter's registered barangay: without GPS, reports stay in or near it.
  const homeBarangay = CEBU_BARANGAYS.find((b) => b.id === user?.barangayId) ?? null;
  // The report point as it is now, for the GPS watch below (which can't read state directly).
  const locationRef = useRef<GeoLocation | null>(null);
  useEffect(() => { locationRef.current = location; }, [location]);
  const withChosenBarangay = (loc: GeoLocation): GeoLocation => {
    const b = chosenBarangayRef.current;
    return b ? { ...loc, barangay: b.name, barangayId: b.id } : loc;
  };

  const stopWatching = () => {
    stopWatchRef.current?.();
    stopWatchRef.current = null;
    if (fallbackTimerRef.current) clearTimeout(fallbackTimerRef.current);
    if (promptTimerRef.current) clearTimeout(promptTimerRef.current);
  };

  // Live GPS: updates the coordinates and street address on the first fix and
  // again as the device moves. If no fix arrives within 30s (e.g. indoors), the
  // registered-barangay fallback is applied -- the watch keeps running, so a
  // real fix still replaces it later unless the user picked a barangay by hand.
  const startWatching = async () => {
    stopWatching();
    gotFixRef.current = false;
    pickedManuallyRef.current = false;
    lockedRef.current = false;
    setGeoStatus('detecting');

    // After 15s without a fix, offer to search for the location by name instead.
    promptTimerRef.current = setTimeout(() => {
      if (gotFixRef.current || pickedManuallyRef.current) return;
      Alert.alert(
        'Still looking for GPS',
        'This is taking longer than usual (GPS is weak indoors). Search for your current location instead?',
        [
          { text: 'Keep waiting', style: 'cancel' },
          { text: 'Search location', onPress: () => setShowSearch(true) },
        ],
      );
    }, 15000);

    fallbackTimerRef.current = setTimeout(() => {
      if (!gotFixRef.current) applyGpsFailureFallback();
    }, 30000);

    try {
      stopWatchRef.current = await watchLocation((loc) => {
        gotFixRef.current = true;
        const fix: GeoLocation = { ...loc, source: 'gps' };
        setGpsFix(fix);
        // A real GPS position replaces a stand-in that it doesn't back up: the barangay centre,
        // or a searched place too far from where the phone actually is (no false reports).
        const current = locationRef.current;
        if (pickedManuallyRef.current && !lockedRef.current && current && locationUnconfirmed(current)
          && (current.source !== 'search' || searchedPlaceProblem(current, fix) !== null)) {
          pickedManuallyRef.current = false;
          if (current.source === 'search') {
            Alert.alert('Using your GPS location', 'Your phone found its GPS position, and it is far from the place you searched. The report will use where you are now.');
          }
        }
        if (pickedManuallyRef.current || lockedRef.current) return;
        setLocation(withChosenBarangay(fix));
        setGeoStatus('found');
      });
    } catch {
      applyGpsFailureFallback();
    }
  };

  useEffect(() => {
    startWatching();
    // Start downloading/warming the on-device AI models as soon as this screen
    // opens, so they're likely already loaded by the time the user finishes
    // framing and capturing their photo.
    loadLocalModel();
    return stopWatching;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCamera = async () => {
    if (photoUris.length >= MAX_PHOTOS) {
      Alert.alert('Photo limit reached', `You can add up to ${MAX_PHOTOS} photos. Remove one to take another.`);
      return;
    }
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permission required', 'Camera permission is needed to capture waste photos.');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: 'images',
      quality: 0.85,
      allowsEditing: false,
    });
    if (!result.canceled && result.assets[0]) {
      if (location?.source === 'gps' && !pickedManuallyRef.current) {
        lockedRef.current = true;
        if (gpsFix) setLocation(withChosenBarangay(gpsFix));
      }
      // Device cameras capture at full sensor resolution (often 12MP+). That
      // one file then gets used three ways at once -- on-screen preview,
      // Storage upload blob, on-device AI tensor decode -- and holding all
      // three in native memory simultaneously is what was causing an
      // OS-level out-of-memory kill after a few report submissions in the
      // same session. Downscaling once immediately after capture (before
      // anything else touches it) fixes it at the source instead of trying
      // to shrink memory use separately in each downstream consumer.
      try {
        const resized = await manipulateAsync(
          result.assets[0].uri,
          [{ resize: { width: 1280 } }],
          { compress: 0.7, format: SaveFormat.JPEG },
        );
        addPhoto(resized.uri);
      } catch (e) {
        console.warn('[Report] Photo downscale failed, using original capture:', e);
        addPhoto(result.assets[0].uri);
      }
      if (trainingConsent === null) setAskingConsent(true);
    }
  };

  const handleSubmit = async () => {
    if (maintenance.enabled) { Alert.alert('Under maintenance', maintenanceText(maintenance.message)); return; }
    if (!photoUri) { Alert.alert('Photo required', 'Please capture a photo first.'); return; }
    if (!location) { Alert.alert('Location needed', 'Waiting for GPS location...'); return; }
    if (!user) return;
    // Without GPS the place can't be checked: only a few such reports a day, and the reporter
    // confirms they are really there.
    if (locationUnconfirmed(location)) {
      const sentToday = await getReportsByUser(user.uid).then((r) => unconfirmedReportsToday(r)).catch(() => 0);
      if (sentToday >= MAX_UNCONFIRMED_PER_DAY) {
        Alert.alert(
          'Turn on your location',
          `You've already sent ${MAX_UNCONFIRMED_PER_DAY} reports without GPS today. To send more, turn on location and Wi-Fi, or step outside so your phone can find where you are.`,
        );
        return;
      }
      const sure = await new Promise<boolean>((resolve) => Alert.alert(
        'Are you at this place now?',
        `Your phone couldn't confirm ${location.address ? `"${location.address.split(',')[0]}"` : 'this place'} with GPS. `
          + 'Only report waste you can see here right now. Officials check every report and reject false ones.',
        [
          { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
          { text: 'Yes, I’m here', onPress: () => resolve(true) },
        ],
        { cancelable: true, onDismiss: () => resolve(false) },
      ));
      if (!sure) return;
    }
    const userName = `${user.firstName} ${user.lastName}`;
    setProcessing(true);
    setAiStep(0);

    // Reports are sent right away; without a connection nothing is saved, and the photo and
    // details stay on screen so the reporter can try again once connected.
    // Let the photo check finish first, so two analyses never share the phone's GPU.
    await photoCheckRef.current?.catch(() => undefined);

    if (!(await isOnline())) {
      setProcessing(false);
      Alert.alert(t('report.noInternetTitle'), t('report.noInternetBody'));
      return;
    }

    // ── STEP 1: Upload the photo and create the report (CRITICAL) ──────────
    let reportId: string;
    let reportNumber: string;
    let photoURLs: string[] | undefined;
    try {
      const result = await createReport(
        user.uid, user.role, userName, photoUri, location, notes, undefined, location.barangayId, location.barangay,
        { concernType, incidentDate, fromCheckpointId: params?.fromCheckpointId, extraPhotoUris: photoUris.slice(1), aiTrainingConsent: trainingConsent === true },
      );
      reportId = result.reportId;
      reportNumber = result.reportNumber;
      photoURLs = result.photoURLs;
    } catch (criticalErr) {
      setProcessing(false);
      console.error('[Submit] CRITICAL — photo upload or report creation failed:', criticalErr);
      Alert.alert(t('report.failedTitle'), t('report.failedBody'));
      return;
    }

    // ── STEP 2: AI analysis, duplicate check, alerts (all non-critical) ────
    setAiStep(1);
    const { ai, aiIssue, proximity } = await analyzeAndSaveReport({
      reportId, reportNumber, userId: user.uid, location, photoUri, waterContext: 'unknown', concernType,
      onlyMine: user.role === 'citizen',
    });

    setAiStep(AI_STEPS.length);
    setProcessing(false);

    const now = new Date().toISOString();
    const reportPayload = {
      id: reportId,
      reportNumber,
      userId: user.uid,
      userRole: user.role,
      userName,
      location,
      notes,
      photoURL: ai.processedImageURL ?? photoURLs?.[0] ?? photoUri,
      ...(photoURLs && photoURLs.length > 1 ? { photoURLs } : {}),
      status: 'pending' as const,
      severity: ai.severityLevel,
      aiAnalysis: ai,
      nearbyReportCount: proximity?.nearbyCount,
      ...(proximity?.duplicateOf ? {
        duplicateOf: proximity.duplicateOf.id,
        duplicateOfNumber: proximity.duplicateOf.reportNumber,
        duplicateDistanceM: proximity.duplicateOf.distanceM,
      } : {}),
      statusHistory: [{ status: 'pending' as const, changedBy: user.uid, changedByName: userName, changedAt: now }],
      createdAt: now,
      updatedAt: now,
    };

    // Put the new report in Redux immediately so History shows it right away
    dispatch(upsertReport(reportPayload));

    if (aiIssue) {
      Alert.alert(
        t('report.submittedTitle'),
        t(aiIssue === 'skipped' ? 'report.aiSkipped' : aiIssue === 'disabled' ? 'report.aiDisabled' : 'report.aiFailed'),
        [{ text: t('report.viewReport'), onPress: () => navigation.replace('CitizenAIResult', { report: reportPayload }) }],
      );
    } else {
      // Replace the form, so Back can't return to it and send the same report twice.
      navigation.replace('CitizenAIResult', { report: reportPayload });
    }
  };

  const refreshLocation = () => {
    chosenBarangayRef.current = null;
    setLocation(null);
    startWatching();
  };

  // Phones with no SIM / no Google Play Services can't get network-assisted
  // location, and raw GPS rarely locks indoors -- without a fallback the report
  // could never be submitted. Use the barangay's center point instead.
  const applyBarangay = (b: CebuBarangay) => {
    setLocation({
      latitude: b.lat,
      longitude: b.lng,
      timestamp: Date.now(),
      barangay: b.name,
      barangayId: b.id,
      address: `${b.name} (approximate - GPS unavailable)`,
      source: 'approximate',
    });
    setGeoStatus('manual');
  };

  // Send the report to another barangay. With a real position it only changes the barangay;
  // without one, the barangay's centre point stands in for the location.
  const chooseReportBarangay = (b: BarangayChoice) => {
    chosenBarangayRef.current = b;
    const known = CEBU_BARANGAYS.find((c) => c.id === b.id);
    if (location && geoStatus !== 'manual') setLocation(withChosenBarangay(location));
    else if (known) { pickedManuallyRef.current = true; applyBarangay(known); }
    else if (location) setLocation(withChosenBarangay(location));
  };

  const applyGpsFailureFallback = () => {
    const registered = CEBU_BARANGAYS.find((b) => b.id === user?.barangayId);
    if (registered) applyBarangay(registered);
    else setGeoStatus('error');
  };

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <BackIcon size={18} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t('report.title')}</Text>
        <View style={{ width: 38 }} />
      </View>

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        {maintenance.enabled && (
          <View style={styles.maintenanceBanner}>
            <Text style={styles.maintenanceText}>{maintenanceText(maintenance.message)}</Text>
          </View>
        )}
        {/* Camera capture */}
        <TouchableOpacity style={styles.camera} onPress={handleCamera} activeOpacity={0.85}>
          <View style={styles.liveBadge}>
            <View style={styles.liveDot} />
            <Text style={styles.liveBadgeText}>{t('report.liveOnly')}</Text>
          </View>
          {photoUri ? (
            <>
              <Image source={{ uri: photoUri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
              <View style={styles.mainTag}><Text style={styles.mainTagText}>Main photo · AI analyzes this one</Text></View>
            </>
          ) : (
            <View style={styles.cameraInner}>
              <CameraIcon color="rgba(255,255,255,0.5)" size={36} />
              <Text style={styles.cameraTip}>{t('report.tapCamera')}</Text>
              <Text style={[styles.cameraTip, styles.cameraHint]}>{t('report.photoHint')}</Text>
            </View>
          )}
        </TouchableOpacity>

        {/* More angles of the same waste: thumbnails, remove, and add another live capture */}
        {photoUris.length > 0 && (
          <View style={styles.thumbRow}>
            {photoUris.map((uri, i) => (
              <View key={uri} style={styles.thumbWrap}>
                <Image source={{ uri }} style={styles.thumb} />
                <TouchableOpacity
                  style={styles.thumbRemove}
                  onPress={() => removePhoto(i)}
                  accessibilityLabel={`Remove photo ${i + 1}`}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Text style={styles.thumbRemoveText}>×</Text>
                </TouchableOpacity>
              </View>
            ))}
            {photoUris.length < MAX_PHOTOS && (
              <TouchableOpacity style={[styles.thumb, styles.thumbAdd]} onPress={handleCamera} accessibilityLabel="Take another photo">
                <CameraIcon color={colors.tealDark} size={18} />
                <Text style={styles.thumbAddText}>Add photo</Text>
              </TouchableOpacity>
            )}
            <Text style={styles.thumbCount}>{photoUris.length}/{MAX_PHOTOS}</Text>
          </View>
        )}

        {photoUris.length > 0 && trainingConsent !== null && (
          <TouchableOpacity style={styles.consentRow} onPress={() => setAskingConsent(true)} accessibilityRole="button">
            <Text style={styles.consentText}>
              {trainingConsent ? '🤖 These photos may help train the AI.' : '🤖 These photos won’t be used to train the AI.'}
            </Text>
            <Text style={styles.consentLink}>Change</Text>
          </TouchableOpacity>
        )}

        {checkingPhoto && photoUris.length > 0 && (
          <Text style={styles.checkingText}>Checking the photo…</Text>
        )}
        {suggestMore && (
          <View style={styles.tipCard}>
            <Text style={styles.tipTitle}>📸 {frameKinds.length} kinds of waste in this photo</Text>
            <Text style={styles.tipBody}>
              The AI spotted {listKinds(frameKinds)}. Add a close-up photo of each so officials can see them clearly.
            </Text>
            <View style={styles.tipButtons}>
              <TouchableOpacity style={styles.tipAdd} onPress={handleCamera} accessibilityLabel="Add a close-up photo">
                <Text style={styles.tipAddText}>Add photo ({photoUris.length}/{Math.min(frameKinds.length, MAX_PHOTOS)})</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.tipSkip} onPress={() => setTipDismissed(true)}>
                <Text style={styles.tipSkipText}>Not now</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* Anti-fake notice */}
        <View style={styles.antiFake}>
          <Svg width={13} height={13} viewBox="0 0 16 16" fill="none">
            <Path d="M8 2l1.5 4.5L14 8l-4.5 1.5L8 14l-1.5-4.5L2 8l4.5-1.5z" stroke={colors.greenText} strokeWidth="2" strokeLinecap="round" />
          </Svg>
          <Text style={styles.antiFakeText}>
            <Text style={{ fontWeight: '600' }}>{t('report.cameraOnly')}</Text> {t('report.cameraOnlyBody')}
          </Text>
        </View>

        <View style={styles.formCard}>
          <Text style={styles.formLabel}>{t('report.concern')}</Text>
          <View style={styles.contextRow}>
            {CONCERNS.map((c) => {
              const on = concernType === c;
              return (
                <TouchableOpacity
                  key={c}
                  style={[styles.contextChip, on && styles.contextChipOn]}
                  onPress={() => setConcernType(c)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                >
                  <Text style={[styles.contextChipText, on && styles.contextChipTextOn]}>{t(`concern.${c}` as StringKey)}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <Text style={styles.formLabel}>{t('report.incidentDate')}</Text>
          <View style={styles.contextRow}>
            {[0, 1, 2, 3, 4, 5, 6].map((ago) => {
              const key = addDaysKey(phDateKey(), -ago);
              const on = incidentDate === key;
              return (
                <TouchableOpacity
                  key={key}
                  style={[styles.contextChip, on && styles.contextChipOn]}
                  onPress={() => setIncidentDate(key)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                >
                  <Text style={[styles.contextChipText, on && styles.contextChipTextOn]}>
                    {ago === 0 ? t('report.today') : ago === 1 ? t('report.yesterday') : formatDateKey(key).replace(/, \d{4}$/, '')}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <Text style={styles.formLabel}>{t('report.notes')}</Text>
          <TextInput
            style={styles.notesInput}
            value={notes}
            onChangeText={setNotes}
            placeholder={t('report.notesPlaceholder')}
            placeholderTextColor={colors.textHint}
            multiline
            maxLength={500}
            textAlignVertical="top"
          />
        </View>

        {/* Geo card */}
        <View style={styles.geoCard}>
          <View style={styles.geoCardHeader}>
            <Text style={styles.geoCardTitle}>📍 {t('report.gpsTitle')}</Text>
            <View style={[styles.geoBadge, geoStatus === 'found' ? styles.geoBadgeOk : styles.geoBadgePending]}>
              <Text style={[styles.geoBadgeText, geoStatus === 'found' && styles.geoBadgeTextOk]}>
                {geoStatus === 'found' ? `✓ ${t('report.gpsVerified')}` : t(geoStatus === 'detecting' ? 'report.gpsLocating' : geoStatus === 'manual' ? 'report.gpsManual' : 'report.gpsNone')}
              </Text>
            </View>
          </View>

          <View style={styles.geoItem}>
            <Svg width={12} height={12} viewBox="0 0 16 16" fill="none">
              <Path d="M8 2a5 5 0 0 1 5 5c0 3.5-5 8-5 8S3 10 3 7a5 5 0 0 1 5-5z" stroke={colors.teal} strokeWidth="2" strokeLinecap="round" />
              <Circle cx="8" cy="7" r="1.5" stroke={colors.teal} strokeWidth="2" />
            </Svg>
            <View>
              <Text style={styles.geoLabel}>{t('report.gpsCoords')}</Text>
              <Text style={styles.geoValue}>
                {location ? `${geoStatus === 'manual' ? '≈ ' : ''}${location.latitude.toFixed(4)}°N, ${location.longitude.toFixed(4)}°E` : geoStatus === 'error' ? 'Not available' : 'Detecting...'}
              </Text>
            </View>
          </View>

          <View style={styles.geoItem}>
            <Svg width={12} height={12} viewBox="0 0 16 16" fill="none">
              <Path d="M2 13V7l6-5 6 5v6" stroke={colors.teal} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              <Path d="M6 13v-3h4v3" stroke={colors.teal} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </Svg>
            <View style={{ flex: 1 }}>
              <Text style={styles.geoLabel}>{t('report.barangay')}</Text>
              <Text style={styles.geoValue}>{location?.barangay || (geoStatus === 'error' ? 'Choose below' : 'Detecting...')}</Text>
              {!!location?.barangay && (
                <Text style={styles.geoHint}>Officials of Brgy. {location.barangay} will handle this report.</Text>
              )}
            </View>
            <TouchableOpacity style={styles.changeBtn} onPress={() => setPickingBarangay(true)} accessibilityLabel="Choose the barangay for this report">
              <Text style={styles.changeBtnText}>Change</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.geoItem}>
            <Svg width={12} height={12} viewBox="0 0 16 16" fill="none">
              <Rect x="2" y="3" width="12" height="11" rx="1" stroke={colors.teal} strokeWidth="2" strokeLinecap="round" />
              <Path d="M5 1v4M11 1v4M2 7h12" stroke={colors.teal} strokeWidth="2" strokeLinecap="round" />
            </Svg>
            <View>
              <Text style={styles.geoLabel}>{t('report.timestamp')}</Text>
              <Text style={styles.geoValue}>{formatPH(new Date())}</Text>
            </View>
          </View>

          {!!location && (
            <Text style={styles.geoHint}>
              {precisionLabel(location)}
              {lockedRef.current && location.source === 'gps' ? ' · saved where the photo was taken' : ''}
            </Text>
          )}
          {/* Only once GPS has failed: while it works, the report uses where the phone is. */}
          {(geoStatus === 'error' || geoStatus === 'manual') && (
            <TouchableOpacity style={styles.searchLocationBtn} onPress={() => setShowSearch(true)}>
              <Text style={styles.searchLocationText}>🔍 {t('report.searchLocation')}</Text>
            </TouchableOpacity>
          )}

          {(geoStatus === 'error' || geoStatus === 'manual') && (
            <View style={styles.fallbackBox}>
              <Text style={styles.fallbackHint}>
                GPS couldn't get a fix (common indoors or without mobile data). Choose your barangay, or move outdoors and refresh.
              </Text>
              <TouchableOpacity style={styles.chooseBrgyBtn} onPress={() => setPickingBarangay(true)} activeOpacity={0.85}>
                <Text style={styles.chooseBrgyText}>
                  {location?.barangay && geoStatus === 'manual' ? `📍 Brgy. ${location.barangay} · Change` : '📍 Choose barangay'}
                </Text>
              </TouchableOpacity>
            </View>
          )}

          <TouchableOpacity onPress={refreshLocation}>
            <Text style={styles.refreshBtn}>🔄 {t('report.refresh')}</Text>
          </TouchableOpacity>
        </View>

        {/* Submit button */}
        <TouchableOpacity
          style={[styles.submitBtn, (!photoUri || !location) && styles.submitBtnDisabled]}
          onPress={handleSubmit}
          disabled={!photoUri || !location || processing}
          activeOpacity={0.85}
        >
          <Text style={styles.submitBtnText}>{t('report.submit')}</Text>
        </TouchableOpacity>
      </ScrollView>

      {/* AI Processing overlay */}
      {processing && (
        <View style={styles.overlay}>
          <ActivityIndicator size="large" color={colors.teal} />
          <Text style={styles.overlayTitle}>{t('report.aiRunning')}</Text>
          <View style={styles.steps}>
            {AI_STEPS.map((step, i) => (
              <View key={step} style={styles.step}>
                <Text style={styles.stepIcon}>
                  {i < aiStep ? '✓' : i === aiStep ? '◌' : '○'}
                </Text>
                <Text style={[
                  styles.stepText,
                  i < aiStep && { color: colors.tealDark },
                  i === aiStep && { color: colors.amberText },
                ]}>
                  {t(step)}
                </Text>
              </View>
            ))}
          </View>
          <View style={styles.modelBadge}>
            <Text style={styles.modelBadgeText}>{t('report.savedBadge')}</Text>
          </View>
        </View>
      )}
      <LocationSearchModal
        visible={showSearch}
        onClose={() => setShowSearch(false)}
        onSelect={(loc) => {
          // You can only report where you are: a searched place far from the phone's GPS is refused.
          // Without GPS, only places in or near the reporter's own barangay.
          const problem = searchedPlaceProblem(loc, gpsFix, homeBarangay);
          if (problem) {
            setShowSearch(false);
            Alert.alert('Can’t use that place', problem);
            return;
          }
          pickedManuallyRef.current = true;
          const picked: GeoLocation = { ...loc, source: 'search' };
          setLocation(withChosenBarangay(picked));
          setGeoStatus('manual');
          setShowSearch(false);
        }}
      />
      <BarangayPickerSheet
        visible={pickingBarangay}
        title="Which barangay is the waterway in?"
        subtitle="The report goes to the barangay you choose, and its officials handle the cleanup."
        selectedId={location?.barangayId}
        homeId={user?.barangayId}
        // Without a GPS position, only barangays with a known centre point can stand in for it.
        // With GPS, only barangays near the phone (the waterway can be just across a boundary).
        choices={gpsFix
          ? [
              ...(gpsFix.barangayId && gpsFix.barangay ? [{ id: gpsFix.barangayId, name: gpsFix.barangay }] : []),
              ...barangaysNear(gpsFix, CEBU_BARANGAYS).filter((c) => c.id !== gpsFix.barangayId).map((c) => ({ id: c.id, name: c.name })),
            ]
          // Without GPS: the reporter's own barangay and its neighbours.
          : homeBarangay
            ? barangaysNear({ latitude: homeBarangay.lat, longitude: homeBarangay.lng }, CEBU_BARANGAYS).map((c) => ({ id: c.id, name: c.name }))
            : CEBU_BARANGAYS.map((c) => ({ id: c.id, name: c.name }))}
        onClose={() => setPickingBarangay(false)}
        onPick={(b) => { setPickingBarangay(false); chooseReportBarangay(b); }}
      />
      <TrainingConsentModal visible={askingConsent} onAnswer={answerConsent} onClose={() => setAskingConsent(false)} />
    </SafeAreaView>
  );
}

const createStyles = (Colors: ThemeColors) => StyleSheet.create({
  consentRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8,
    backgroundColor: Colors.white, borderRadius: 10, borderWidth: 0.5, borderColor: Colors.border,
    paddingHorizontal: 12, paddingVertical: 8,
  },
  consentText: { flex: 1, fontSize: 12, color: Colors.textMuted },
  consentLink: { fontSize: 12, fontWeight: '600', color: Colors.tealDark },
  container: { flex: 1, backgroundColor: Colors.grayBg },
  geoHint: { fontSize: 11, color: Colors.textMuted, marginTop: 2 },
  chooseBrgyBtn: { marginTop: 8, alignSelf: 'flex-start', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16, backgroundColor: Colors.tealLight, borderWidth: 1, borderColor: Colors.tealMid },
  chooseBrgyText: { fontSize: 13, fontWeight: '700', color: Colors.tealDark },
  changeBtn: { marginLeft: 'auto', alignSelf: 'center', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, backgroundColor: Colors.tealLight },
  changeBtnText: { fontSize: 12, fontWeight: '700', color: Colors.tealDark },
  header: {
    backgroundColor: Colors.white, paddingHorizontal: 16, paddingVertical: 12,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderBottomWidth: 0.5, borderBottomColor: Colors.border,
  },
  headerTitle: { fontSize: 16, fontWeight: '500', color: Colors.textPrimary },
  backBtn: {
    width: 38, height: 38, borderRadius: 19, backgroundColor: Colors.grayBg,
    alignItems: 'center', justifyContent: 'center',
  },
  maintenanceBanner: { backgroundColor: Colors.amberBg, borderRadius: 12, padding: 12, borderWidth: 0.5, borderColor: Colors.amber },
  maintenanceText: { fontSize: 12, color: Colors.amberText, lineHeight: 17 },
  body: { padding: 16, gap: 14, paddingBottom: 24 },
  camera: {
    borderRadius: 16, backgroundColor: '#1A1A18', height: 160,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 2, borderColor: Colors.teal, overflow: 'hidden', position: 'relative',
  },
  liveBadge: {
    position: 'absolute', top: 8, alignSelf: 'center',
    backgroundColor: Colors.red, flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 10, paddingVertical: 3, borderRadius: 20, zIndex: 2,
  },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#fff' },
  liveBadgeText: { fontSize: 9, fontWeight: '600', color: '#fff', letterSpacing: 0.4 },
  cameraInner: { alignItems: 'center', gap: 4, zIndex: 1 },
  cameraTip: { fontSize: 11, color: 'rgba(255,255,255,0.5)', marginTop: 6 },
  cameraHint: { color: 'rgba(255,255,255,0.75)', textAlign: 'center', paddingHorizontal: 24 },
  mainTag: { position: 'absolute', bottom: 8, left: 8, backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 },
  mainTagText: { fontSize: 10, fontWeight: '600', color: '#fff' },
  thumbRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  thumbWrap: { position: 'relative' },
  thumb: { width: 64, height: 64, borderRadius: 10, backgroundColor: Colors.border },
  thumbRemove: {
    position: 'absolute', top: -6, right: -6, width: 22, height: 22, borderRadius: 11,
    backgroundColor: Colors.red, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: Colors.white,
  },
  thumbRemoveText: { color: '#fff', fontSize: 14, fontWeight: '700', lineHeight: 16 },
  thumbAdd: { alignItems: 'center', justifyContent: 'center', gap: 2, borderWidth: 1.5, borderStyle: 'dashed', borderColor: Colors.teal, backgroundColor: Colors.tealLight },
  thumbAddText: { fontSize: 10, fontWeight: '700', color: Colors.tealDark },
  thumbCount: { fontSize: 11, color: Colors.textMuted, marginLeft: 'auto' },
  checkingText: { fontSize: 11, color: Colors.textMuted, marginTop: -6 },
  tipCard: { backgroundColor: Colors.blueBg, borderRadius: 12, padding: 12, gap: 6, borderWidth: 0.5, borderColor: Colors.blue },
  tipTitle: { fontSize: 13, fontWeight: '700', color: Colors.blueText },
  tipBody: { fontSize: 12, color: Colors.blueText, lineHeight: 17 },
  tipButtons: { flexDirection: 'row', gap: 8, marginTop: 2 },
  tipAdd: { backgroundColor: Colors.blueText, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 },
  tipAddText: { fontSize: 12, fontWeight: '700', color: '#fff' },
  tipSkip: { borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 },
  tipSkipText: { fontSize: 12, fontWeight: '600', color: Colors.blueText },
  antiFake: {
    flexDirection: 'row', gap: 8, alignItems: 'flex-start',
    backgroundColor: Colors.greenBg, borderRadius: 10, padding: 9,
    borderWidth: 0.5, borderColor: 'rgba(99,153,34,0.25)',
  },
  antiFakeText: { flex: 1, fontSize: 10, color: Colors.greenText, lineHeight: 15 },
  geoCard: {
    backgroundColor: Colors.white, borderRadius: 16, padding: 16, gap: 8,
    shadowColor: Colors.shadow, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 8, elevation: 1,
  },
  geoCardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  geoCardTitle: { fontSize: 12, fontWeight: '500', color: Colors.textPrimary },
  geoBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 7, paddingVertical: 2, borderRadius: 20,
    backgroundColor: Colors.grayBg,
  },
  geoBadgeOk: { backgroundColor: Colors.tealLight },
  geoBadgePending: { backgroundColor: Colors.grayBg },
  geoBadgeText: { fontSize: 9, fontWeight: '600', color: Colors.textMuted },
  geoBadgeTextOk: { color: Colors.tealDark },
  geoItem: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  geoLabel: { fontSize: 10, color: Colors.textMuted },
  geoValue: { fontSize: 12, fontWeight: '500', color: Colors.textPrimary },
  refreshBtn: { fontSize: 10, color: Colors.teal, alignSelf: 'flex-end' },
  searchLocationBtn: {
    marginTop: 4, paddingVertical: 9, borderRadius: 10, alignItems: 'center',
    backgroundColor: Colors.tealLight,
  },
  searchLocationText: { fontSize: 11, fontWeight: '600', color: Colors.tealDark },
  fallbackBox: { gap: 8, marginTop: 4 },
  fallbackHint: { fontSize: 10, color: Colors.textMuted, lineHeight: 15 },
  chipRow: { gap: 6 },
  chip: {
    paddingHorizontal: 11, paddingVertical: 6, borderRadius: 20,
    backgroundColor: Colors.grayBg,
  },
  chipActive: { backgroundColor: Colors.teal },
  chipText: { fontSize: 11, color: Colors.textPrimary },
  chipTextActive: { color: '#fff', fontWeight: '600' },
  submitBtn: {
    backgroundColor: Colors.teal, borderRadius: 12,
    paddingVertical: 11, alignItems: 'center',
  },
  submitBtnDisabled: { opacity: 0.5 },
  submitBtnText: { fontSize: 12, fontWeight: '500', color: '#fff' },
  overlay: {
    ...StyleSheet.absoluteFill, backgroundColor: 'rgba(255,255,255,0.96)',
    alignItems: 'center', justifyContent: 'center', gap: 14, zIndex: 50,
  },
  overlayTitle: { fontSize: 14, fontWeight: '500', color: Colors.textPrimary },
  steps: { gap: 5, width: 200 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  stepIcon: { width: 14, textAlign: 'center' },
  stepText: { fontSize: 11, color: Colors.textHint },
  modelBadge: {
    backgroundColor: Colors.tealLight, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6,
  },
  modelBadgeText: { fontSize: 10, color: Colors.tealDark },
  formCard: {
    backgroundColor: Colors.white, borderRadius: 16, padding: 14, gap: 9,
    shadowColor: Colors.shadow, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 8, elevation: 1,
  },
  formLabel: { fontSize: 12, fontWeight: '600', color: Colors.textPrimary },
  contextRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  contextChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 20, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.grayBg },
  contextChipOn: { backgroundColor: Colors.teal, borderColor: Colors.teal },
  contextChipText: { fontSize: 12, color: Colors.textSecondary, fontWeight: '500' },
  contextChipTextOn: { color: '#fff', fontWeight: '600' },
  notesInput: {
    minHeight: 72, borderRadius: 12, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.grayBg,
    paddingHorizontal: 12, paddingVertical: 10, fontSize: 13, color: Colors.textPrimary,
  },
});
