import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Image,
  TextInput,
  Animated,
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  FlatList,
  Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useRouter, useLocalSearchParams } from 'expo-router';
import { usePreventRemove } from '@react-navigation/native';
import { getColors } from '../constants/theme';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import OsmMap, { type OsmMapHandle } from '../components/OsmMap';
import * as Location from 'expo-location';
import * as ImagePicker from 'expo-image-picker';
import { useOrders } from '../contexts/OrdersContext';
import { notifyAudience } from '../services/notifyService';
import { searchBrands, searchModels, searchIssues, Brand, Issue } from '../constants/repairData';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { logger } from '../utils/logger';
import DiscountCodeField from '../components/request/DiscountCodeField';
import NotListedHint from '../components/request/NotListedHint';
import { createRequestStyles } from '../components/request/requestStyles';
import { BrandLogo } from '../components/BrandLogo';
import { uploadOrderMedia } from '../services/storageService';
import { searchPlaces, isGooglePlacesEnabled, type PlaceResult } from '../services/placesService';
import { getFriendlyError } from '../utils/errorMessages';
import { tapLight } from '../utils/haptics';
import { estimateForIssue } from '../services/estimateService';
import { formatEstimate, sumEstimates, type EstimateResult } from '../utils/estimate';
import {
  getRegionTree,
  resolveDeliveryFee,
  type RegionWithCities,
  type CityWithNeighborhoods,
} from '../services/serviceAreasService';
import {
  computeDeliveryFee,
  getCityCentroid,
  haversineKm,
  type ComputedDeliveryFee,
} from '../utils/deliveryPricing';
import { pointsForSpend } from '../constants/loyalty';
import { supabase } from '../services/supabaseClient';
import { PressableScale, AnimatedTouchable } from '../components/ui/PressableScale';
import {
  SPARE_PART_LABELS,
  SPARE_PART_DESCRIPTIONS,
  SPARE_PART_MULTIPLIERS,
  PROTECTION_ADDONS,
  getAccessorySuggestions,
  type SparePartQuality,
  type AddonItem,
} from '../types/order';
import {
  discountAmount,
  recordDiscountRedemption,
  type DiscountCode,
} from '../services/discountService';
import { getPlatformSettings, type PlatformSettings } from '../services/platformSettingsService';
import { getAccessories, getProtection } from '../services/pricingRegistryService';
import ServiceCenterCard from '../components/ServiceCenterCard';
import { Riyal } from '../components/Riyal';
import GearLoader from '../components/GearLoader';
import {
  getRequestStepMethods,
  type PaymentMethod as AdminPaymentMethod,
} from '../services/paymentMethodsService';
import ScreenHeader from '../components/ui/ScreenHeader';
import { EmptyState } from '../components/ui/EmptyState';
import { deviceName } from '../utils/deviceName';
import { REQUEST_STEP, nextRequestStep } from '../utils/requestSteps';

/** Long enough to see the choice highlighted before moving on. */
const AUTO_ADVANCE_MS = 220;

const SERVICE_TYPES = [
  {
    id: 'mobile',
    name: 'فني متنقل',
    nameEn: 'Mobile Technician',
    description: 'يأتي الفني إلى موقعك ويصلح الجهاز في المكان',
    descriptionEn: 'Technician comes to your location and fixes on-site',
    icon: 'account-wrench'
  },
  {
    id: 'pickup',
    name: 'استلام وتوصيل',
    nameEn: 'Pickup & Delivery',
    description: 'نستلم جهازك ونوصله لمحل متعاقد ونرجعه بعد الإصلاح',
    descriptionEn: 'We pickup your device, deliver to partner shop, and return after repair',
    icon: 'truck-delivery'
  },
  {
    id: 'personal_handoff',
    name: 'تسليم واستلام شخصي',
    nameEn: 'Personal hand-off',
    description: 'تُحضر جهازك إلى مركز Fixate وتستلمه منه بعد الإصلاح، بدون رسوم توصيل',
    descriptionEn: 'Bring your device to the Fixate center and collect it after the repair, with no delivery fee',
    icon: 'account-switch-outline'
  },
];

const DEVICE_TYPES = [
  { id: 'phone', name: 'جوال', nameEn: 'Phone', icon: 'cellphone', available: true },
  { id: 'tablet', name: 'تابلت', nameEn: 'Tablet', icon: 'tablet', available: true },
  { id: 'laptop', name: 'لابتوب', nameEn: 'Laptop', icon: 'laptop', available: true },
  { id: 'watch', name: 'ساعة ذكية', nameEn: 'Smart Watch', icon: 'watch', available: true },
  { id: 'gaming', name: 'أجهزة الألعاب', nameEn: 'Gaming Devices', icon: 'gamepad-variant', available: true },
  { id: 'other', name: 'أجهزة أخرى', nameEn: 'Other Devices', icon: 'devices', available: true },
  { id: 'printer', name: 'طابعة', nameEn: 'Printer', icon: 'printer', available: false },
  { id: 'headphones', name: 'سماعات', nameEn: 'Headphones', icon: 'headphones', available: false },
  { id: 'tv', name: 'شاشة/تلفاز', nameEn: 'TV/Monitor', icon: 'television', available: false },
  { id: 'appliance', name: 'أجهزة منزلية', nameEn: 'Home Appliances', icon: 'home-outline', available: false },
];

export default function RequestScreen() {
  const router = useRouter();
  const { createOrder } = useOrders();
  const { language, isDark } = useApp();
  const { user, userProfile } = useAuth();
  const isRTL = language === 'ar';

  // Repair service areas — Saudi-wide, admin-controlled (service_area_*
  // tables). Only enabled regions and cities are offered to the customer.
  const [regionTree, setRegionTree] = useState<RegionWithCities[]>([]);
  const [selectedCityId, setSelectedCityId] = useState<string | null>(null);
  useEffect(() => {
    // The FULL tree (disabled areas included) is needed so the pin
    // auto-detect can assign the pin to its true nearest city and then
    // reject it when that city is off — matching only against enabled
    // cities let a pin in a disabled city (e.g. Dammam) snap to a nearby
    // enabled one (e.g. Qatif) and book anyway.
    getRegionTree(false)
      .then((tree) => setRegionTree(tree))
      .catch(() => undefined);
  }, []);
  const [address, setAddress] = useState('');
  const [selectedNeighborhood, setSelectedNeighborhood] = useState('');
  
  const tc = getColors(isDark);
  const COLORS = {
    primary: tc.primary,
    background: tc.background,
    card: tc.card,
    cardAlt: tc.cardAlt,
    text: tc.text,
    gray: tc.textSecondary,
    border: tc.border,
    lightGreen: tc.primarySoft,
    error: tc.error,
  };

  const styles = createRequestStyles(COLORS, isRTL);
  const [currentStep, setCurrentStep] = useState(0);
  const [isEditing, setIsEditing] = useState(false);
  const navigation = useNavigation();
  const advanceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (advanceTimer.current) clearTimeout(advanceTimer.current);
  }, []);

  const [selectedServiceType, setSelectedServiceType] = useState<string>('mobile');
  // Personal hand-off has no delivery leg, so the delivery fee is dropped
  // to zero. Other service types still resolve from the region/area config.
  const selectedCity =
    regionTree.flatMap((r) => r.cities).find((c) => c.id === selectedCityId) ?? null;
  const selectedCityRegion =
    regionTree.find((r) => r.cities.some((c) => c.id === selectedCityId)) ?? null;
  // A city is bookable only when both its region and the city itself are on.
  const selectedCityAvailable =
    !!selectedCity &&
    !!selectedCityRegion &&
    selectedCityRegion.enabled !== false &&
    selectedCity.enabled !== false;

  // Pre-select the device when arriving from the Services screen tiles
  // (?device=phone|laptop|…); only honour an id that maps to an available type.
  const { device: deviceParam } = useLocalSearchParams<{ device?: string }>();
  const initialDeviceType =
    deviceParam && DEVICE_TYPES.some((d) => d.id === deviceParam && d.available)
      ? deviceParam
      : null;
  const [selectedDeviceType, setSelectedDeviceType] = useState<string | null>(initialDeviceType);
  const [selectedBrand, setSelectedBrand] = useState<Brand | null>(null);
  const [selectedModel, setSelectedModel] = useState<string | null>(null);
  // Multi-select: the customer can report several faults in one request. The
  // first selection is the "primary" issue (drives service_id);
  // all names are composed into issue_description.
  const [selectedIssues, setSelectedIssues] = useState<Issue[]>([]);
  const selectedIssue = selectedIssues[0] ?? null;
  const toggleIssue = (issue: Issue) =>
    setSelectedIssues((prev) =>
      prev.some((i) => i.id === issue.id)
        ? prev.filter((i) => i.id !== issue.id)
        : [...prev, issue]
    );
  const [issueDescription, setIssueDescription] = useState('');
  const [mediaFiles, setMediaFiles] = useState<string[]>([]);
  // Seed from the calculator's quality selection when arriving via
  // "Book Now"; an absent/invalid param falls back to the old default.
  const { quality: qualityParam } = useLocalSearchParams<{ quality?: string }>();
  const [sparePartQuality, setSparePartQuality] = useState<SparePartQuality>(
    (['original', 'high_quality', 'economy'] as const).includes(qualityParam as SparePartQuality)
      ? (qualityParam as SparePartQuality)
      : 'original'
  );

  // "Other Devices" free-text entry (used when selectedDeviceType === 'other').
  const [otherDeviceName, setOtherDeviceName] = useState('');
  const [otherDeviceModel, setOtherDeviceModel] = useState('');

  // Smart initial estimate — recomputed whenever the inputs that shape it
  // change (issue, spare-part tier, region). Data-driven: remote overrides
  // from platform_settings with the curated repairData baselines as fallback.
  // Displayed as a clearly-labelled ESTIMATE; technicians still send their
  // own offers and the customer chooses.
  const [estimate, setEstimate] = useState<EstimateResult | null>(null);
  useEffect(() => {
    if (!selectedIssue) {
      setEstimate(null);
      return;
    }
    let cancelled = false;
    Promise.all(selectedIssues.map((issue) => estimateForIssue(issue, {
      sparePartQuality,
      regionCode: selectedCityRegion?.code ?? null,
      context: {
        deviceType: selectedDeviceType,
        brand: selectedDeviceType === 'other' ? otherDeviceName.trim() : selectedBrand?.name ?? null,
        model: selectedDeviceType === 'other' ? otherDeviceModel.trim() : selectedModel ?? null,
        category: (issue as any).category ?? null,
        repairType: issue.id,
      },
    })))
      .then((results) => {
        if (!cancelled) setEstimate(sumEstimates(results));
      })
      .catch(() => {
        if (!cancelled) setEstimate(null);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedIssues, sparePartQuality, selectedCityRegion?.code, selectedBrand?.id, selectedModel, otherDeviceName, otherDeviceModel, selectedDeviceType]);

  // Optional upsells captured in the Details step.
  const [selectedAccessories, setSelectedAccessories] = useState<AddonItem[]>([]);
  const [selectedProtection, setSelectedProtection] = useState<AddonItem[]>([]);
  // Admin-managed catalog (§4) with the hardcoded suggestions as the seed so
  // the list is never empty before the async load resolves.
  const [accessoryCatalog, setAccessoryCatalog] = useState<AddonItem[]>(
    () => getAccessorySuggestions(null)
  );
  const [protectionCatalog, setProtectionCatalog] = useState<AddonItem[]>(
    () => PROTECTION_ADDONS
  );
  useEffect(() => {
    let cancelled = false;
    Promise.all([getAccessories(selectedDeviceType), getProtection()])
      .then(([acc, prot]) => {
        if (cancelled) return;
        setAccessoryCatalog(acc);
        setProtectionCatalog(prot);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selectedDeviceType]);

  const isOtherDevice = selectedDeviceType === 'other';

  // Only the code is stored: the saving follows the estimate when the
  // customer changes the faults or the part quality.
  const [discountInput, setDiscountInput] = useState('');
  const [appliedCode, setAppliedCode] = useState<DiscountCode | null>(null);
  const estimatedTotal = estimate?.hasEstimate
    ? estimate.typical
    : Math.round(
        selectedIssues.reduce((sum, i) => sum + (i.estimatedPrice ?? 0), 0) *
          SPARE_PART_MULTIPLIERS[sparePartQuality]
      );
  const discountSaving = appliedCode ? discountAmount(appliedCode, estimatedTotal) : 0;

  const [brandSearch, setBrandSearch] = useState('');
  const [modelSearch, setModelSearch] = useState('');
  const [issueSearch, setIssueSearch] = useState('');
  
  const [filteredBrands, setFilteredBrands] = useState<Brand[]>([]);
  const [filteredModels, setFilteredModels] = useState<string[]>([]);
  const [filteredIssues, setFilteredIssues] = useState<Issue[]>([]);
  
  // Platform settings drive commitment fee + loyalty earn rate. We start
  // with optimistic defaults so the UI renders something sane on first
  // paint, then refresh from the DB when available.
  const [platformSettings, setPlatformSettings] = useState<PlatformSettings | null>(null);
  useEffect(() => {
    getPlatformSettings().then(setPlatformSettings).catch(() => {});
  }, []);

  // Admin-managed methods shown in the illustrative payment step. The real
  // payment happens later, on the payment page after quote approval.
  const [requestPayMethods, setRequestPayMethods] = useState<AdminPaymentMethod[]>([]);
  // Informational preference only — the real payment happens after quote
  // acceptance. Selecting here just records the customer's awareness/choice.
  const [prefMethod, setPrefMethod] = useState<string | null>(null);
  useEffect(() => {
    getRequestStepMethods()
      .then((list) => {
        setRequestPayMethods(list);
        const first = list.find((m) => !m.is_coming_soon);
        if (first) setPrefMethod(first.code);
      })
      .catch(() => undefined);
  }, []);

  // Admin-controlled fees. The real repair price is never known up front —
  // it is set by the marketplace offer the customer accepts.
  const inspectionFeeDue = (platformSettings?.inspectionEnabled ?? false)
    ? Math.max(0, platformSettings?.inspectionFee ?? 0)
    : 0;
  const commitmentDue = (platformSettings?.commitmentEnabled ?? false)
    ? Math.max(0, platformSettings?.commitmentFee ?? 0)
    : 0;

  const [location, setLocation] = useState<any>(null);
  const [isLocating, setIsLocating] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Once sent, the form can be left freely and never sent twice.
  const [isSent, setIsSent] = useState(false);
  const [mapReady, setMapReady] = useState(false);

  // Place search on the map step. Backed by placesService — Google Places
  // (Arabic & English, Saudi-biased) when a key is configured, otherwise the
  // same expo-location geocoder as before. Selecting a result only moves the
  // map; the existing onRegionChangeComplete drag handler still owns
  // address/city detection, so the submit payload flow stays untouched.
  const mapRef = useRef<OsmMapHandle>(null);

  // Set the dropped-pin location + reverse-geocode the address. Shared by the
  // map's drag handler, the place-search result, and the GPS button so all
  // three keep the address/city auto-detection identical.
  const applyPickedLocation = async (latitude: number, longitude: number) => {
    setLocation({ latitude, longitude, latitudeDelta: 0.01, longitudeDelta: 0.01 });
    try {
      const places = await Location.reverseGeocodeAsync({ latitude, longitude });
      const p = places?.[0];
      if (p) {
        const composed = [(p.street ?? '').trim(), (p.district ?? '').trim(), (p.city ?? '').trim()]
          .filter(Boolean)
          .join(', ');
        if (composed) setAddress(composed);
        setSelectedNeighborhood((p.district ?? '').trim());
      }
    } catch {
      // reverse geocode is best-effort
    }
  };
  const [placeQuery, setPlaceQuery] = useState('');
  const [isSearchingPlace, setIsSearchingPlace] = useState(false);
  const [placeSearchError, setPlaceSearchError] = useState<string | null>(null);
  const [placeResults, setPlaceResults] = useState<PlaceResult[]>([]);
  // Suppresses the search-as-you-type effect when we set the query
  // programmatically after the customer picks a result.
  const suppressAutoSearchRef = useRef(false);

  const runPlaceSearch = async (showEmptyError: boolean) => {
    const query = placeQuery.trim();
    if (!query || isSearchingPlace) return;
    setIsSearchingPlace(true);
    setPlaceSearchError(null);
    try {
      const results = await searchPlaces(query, isRTL ? 'ar' : 'en');
      if (results.length === 1 && showEmptyError) {
        // Explicit submit with a single match — go straight there.
        selectPlace(results[0]);
        return;
      }
      setPlaceResults(results);
      if (!results.length && showEmptyError) {
        setPlaceSearchError(isRTL ? 'لم يتم العثور على نتائج لهذا البحث' : 'No results found for this search');
      }
    } catch {
      if (showEmptyError) {
        setPlaceSearchError(isRTL ? 'فشل البحث، حاول مرة أخرى' : 'Search failed, please try again');
      }
    } finally {
      setIsSearchingPlace(false);
    }
  };

  const handlePlaceSearch = () => runPlaceSearch(true);

  // Search-as-you-type, only when Google Places is configured (the native
  // geocoder fallback is rate-limited, so it stays submit-driven).
  useEffect(() => {
    if (!isGooglePlacesEnabled()) return;
    if (suppressAutoSearchRef.current) {
      suppressAutoSearchRef.current = false;
      return;
    }
    const query = placeQuery.trim();
    if (query.length < 3) {
      setPlaceResults([]);
      return;
    }
    const timer = setTimeout(() => runPlaceSearch(false), 450);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeQuery]);

  const selectPlace = (place: PlaceResult) => {
    Keyboard.dismiss();
    suppressAutoSearchRef.current = true;
    setPlaceQuery(place.name);
    setPlaceResults([]);
    setPlaceSearchError(null);
    // Recenter the map if it's already mounted; applyPickedLocation seeds the
    // location (mounting the map) and refreshes the address either way.
    if (location) {
      mapRef.current?.recenter(place.latitude, place.longitude, 15);
    }
    applyPickedLocation(place.latitude, place.longitude);
  };

  // Auto-detect serviceable city from the dropped pin. The pin is
  // assigned to its true nearest city across ALL known cities (enabled
  // or not), and only accepted when that city — and its region — is
  // enabled. Matching against enabled cities only allowed a pin inside
  // a disabled city to snap to a nearby enabled neighbour (Dammam pin →
  // Qatif coverage) and book anyway.
  //
  // Per-city admin geometry (center_lat/center_lng + radius_km from the
  // map editor) overrides the static centroid + default radius.
  const SERVICE_RADIUS_KM = 50;
  const autoDetectedCityId = useMemo(() => {
    if (!location?.latitude || !location?.longitude) return null;
    const pin = { lat: location.latitude, lng: location.longitude };
    let best: { city: CityWithNeighborhoods; region: RegionWithCities; km: number } | null = null;
    for (const r of regionTree) {
      for (const c of r.cities) {
        const centroid =
          c.center_lat != null && c.center_lng != null
            ? { lat: c.center_lat, lng: c.center_lng }
            : getCityCentroid(c.name_en, c.name_ar);
        if (!centroid) continue;
        const km = haversineKm(centroid, pin);
        if (!best || km < best.km) best = { city: c, region: r, km };
      }
    }
    if (!best) return null;
    const radius = best.city.radius_km != null && best.city.radius_km > 0
      ? best.city.radius_km
      : SERVICE_RADIUS_KM;
    if (best.km > radius) return null;
    // Nearest city found — bookable only when its whole chain is on.
    if (best.region.enabled === false || best.city.enabled === false) return null;
    return best.city.id;
  }, [location?.latitude, location?.longitude, regionTree]);
  useEffect(() => {
    // Sync the detected city into selection. When the pin moves outside
    // any enabled city, clear the selection so Submit becomes disabled.
    if (autoDetectedCityId !== selectedCityId) {
      setSelectedCityId(autoDetectedCityId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoDetectedCityId]);
  const pinOutsideCoverage =
    !!location?.latitude &&
    !!location?.longitude &&
    !autoDetectedCityId;

  // Filter the SERVICE_TYPES menu against the admin toggles so disabled
  // booking modes never appear in the customer's first step. Resolved
  // each render so a settings refresh propagates without a remount.
  const enabledServiceTypes = useMemo(() => {
    return SERVICE_TYPES.filter((t) => {
      if (!platformSettings) return true; // optimistic until settings load
      if (t.id === 'mobile') return platformSettings.serviceMobileEnabled;
      if (t.id === 'pickup') return platformSettings.servicePickupEnabled;
      if (t.id === 'personal_handoff') return platformSettings.serviceHandoffEnabled;
      return true;
    });
  }, [platformSettings]);
  // If the currently-selected type just got disabled by admin, snap to
  // the first remaining one so the customer isn't stuck on an invalid
  // step (or on a transparently-disappeared option).
  useEffect(() => {
    if (
      enabledServiceTypes.length > 0 &&
      !enabledServiceTypes.some((t) => t.id === selectedServiceType)
    ) {
      setSelectedServiceType(enabledServiceTypes[0].id);
    }
  }, [enabledServiceTypes, selectedServiceType]);

  // Admin-controlled free-delivery overrides. The master switch flips
  // delivery to free for every customer; the promo code (case-insensitive)
  // flips it for the single customer who typed the code into the
  // discount field.
  const adminFreeDelivery = !!platformSettings?.freeDeliveryEnabled;
  const freeDeliveryPromo = (platformSettings?.freeDeliveryPromoCode ?? '').trim();
  const promoFreeDelivery =
    !!freeDeliveryPromo &&
    discountInput.trim().toUpperCase() === freeDeliveryPromo.toUpperCase();

  // Free delivery wins over every priced path. Personal hand-off has no
  // delivery leg; the admin master switch and the promo code deliberately
  // zero the fee everywhere. This MUST be applied after the zone/distance
  // resolution below — otherwise a city/neighborhood flat fee (every city
  // currently has one) silently re-charges an order the UI shows as "Free".
  const freeDeliveryOverride =
    selectedServiceType === 'personal_handoff' ||
    adminFreeDelivery ||
    promoFreeDelivery;

  // Distance-based delivery fee with a hard 40-SAR cap. We pass the
  // service-area city (centroid lookup) AND the customer's GPS pin —
  // the helper picks tier-by-distance when both are present, falls back
  // to the admin-managed flat fee, or zero on the free override.
  const deliveryQuote: ComputedDeliveryFee = computeDeliveryFee({
    customer: location && location.latitude && location.longitude
      ? { lat: location.latitude, lng: location.longitude }
      : null,
    cityNameEn: selectedCity?.name_en ?? null,
    cityNameAr: selectedCity?.name_ar ?? null,
    flatFee: selectedCity?.delivery_fee ?? null,
    freeOverride: freeDeliveryOverride,
  });
  const baseDeliveryFee = deliveryQuote.fee;
  // Region → City → Neighborhood resolution. The nested tree already
  // carries every neighborhood for the selected city, so the lookup is
  // synchronous: neighborhood fee (when matched + enabled) overrides the
  // city default; otherwise the city's `delivery_fee` is used.
  const zoneDeliveryFee = resolveDeliveryFee(selectedCity, selectedNeighborhood);
  const deliveryFee = freeDeliveryOverride
    ? 0
    : zoneDeliveryFee > 0
      ? zoneDeliveryFee
      : baseDeliveryFee;
  const isFreeDelivery = deliveryFee === 0;
  
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(30)).current;
  
  const STEPS = isRTL
    ? ['الخدمة', 'الجهاز', 'الماركة', 'الموديل', 'العطل', 'التفاصيل', 'الموقع', 'المراجعة والإرسال']
    : ['Service', 'Device', 'Brand', 'Model', 'Issue', 'Details', 'Location', 'Review & send'];

  useEffect(() => {
    checkUser();
  }, []);

  const checkUser = async () => {
    if (!user) {
      Alert.alert(
        isRTL ? 'تسجيل الدخول مطلوب' : 'Login Required',
        isRTL ? 'يجب عليك تسجيل الدخول لرفع طلب صيانة' : 'You must login to submit a repair request',
        [
          { text: isRTL ? 'إلغاء' : 'Cancel', onPress: () => router.replace('/(customer)'), style: 'cancel' },
          { text: isRTL ? 'تسجيل الدخول' : 'Login', onPress: () => router.replace('/login-otp') }
        ]
      );
    }
  };

  useEffect(() => {
    fadeAnim.setValue(0);
    slideAnim.setValue(30);
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 220, useNativeDriver: true }),
      Animated.spring(slideAnim, { toValue: 0, friction: 8, tension: 40, useNativeDriver: true }),
    ]).start();
  }, [currentStep]);

  useEffect(() => {
    if (selectedDeviceType) {
      setFilteredBrands(searchBrands(brandSearch, selectedDeviceType));
    }
  }, [brandSearch, selectedDeviceType]);

  useEffect(() => {
    if (selectedBrand) {
      setFilteredModels(searchModels(selectedBrand.id, modelSearch));
    }
  }, [modelSearch, selectedBrand]);

  useEffect(() => {
    if (selectedDeviceType) {
      setFilteredIssues(searchIssues(selectedDeviceType, issueSearch));
    }
  }, [issueSearch, selectedDeviceType]);

  // Auto-fetch location when the user lands on the location step (saves a
  // tap). Skipped for drop-off / handoff — no customer location is needed.
  useEffect(() => {
    if (
      currentStep === REQUEST_STEP.location &&
      selectedServiceType !== 'personal_handoff' &&
      !location &&
      !isLocating
    ) {
      handleLocationRequest();
    }
  }, [currentStep]);

  const handleLocationRequest = async () => {
    setIsLocating(true);
    try {
      const { status, canAskAgain } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert(
          isRTL ? 'لم نتمكن من تحديد موقعك' : "We couldn't get your location",
          isRTL
            ? 'ابحث عن عنوانك في خانة البحث، أو اسمح للتطبيق بالوصول إلى موقعك.'
            : 'Search for your address, or allow the app to use your location.',
          canAskAgain
            ? undefined
            : [
                { text: isRTL ? 'حسناً' : 'OK', style: 'cancel' },
                { text: isRTL ? 'فتح الإعدادات' : 'Open Settings', onPress: () => { Linking.openSettings().catch(() => undefined); } },
              ]
        );
        return;
      }

      const loc = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });

      if (loc && loc.coords) {
        const { latitude, longitude } = loc.coords;
        logger.info('Request screen: GPS reading', { latitude, longitude });
        setLocation({
          latitude,
          longitude,
          latitudeDelta: 0.005,
          longitudeDelta: 0.005,
        });
        // Recenter the map onto the fresh GPS fix if it's already mounted.
        mapRef.current?.recenter(latitude, longitude, 16);

        // Reverse geocode is a hint for the address field; allowed to fail
        // silently. Country-mismatch is logged but never blocks the flow —
        // the customer's explicit city selection is the source of truth.
        try {
          const reverseGeocode = await Location.reverseGeocodeAsync({ latitude, longitude });
          if (reverseGeocode.length > 0) {
            const addr = reverseGeocode[0];
            const composed = [addr.street, addr.district, addr.city].filter(Boolean).join(', ');
            if (composed) setAddress(composed);
            setSelectedNeighborhood((addr.district ?? '').trim());
            const country = ((addr as any).isoCountryCode || addr.country || '').toString().toUpperCase();
            if (country && country !== 'SA' && country !== 'SAUDI ARABIA') {
              logger.warn('Reverse geocode country is not SA (allowed)', { country, latitude, longitude });
            }
          }
        } catch (geoErr) {
          logger.warn('Reverse geocode failed (non-blocking)', geoErr);
        }
      }
    } catch (error) {
      logger.error('Failed to get device location', error);
      Alert.alert(isRTL ? 'خطأ' : 'Error', isRTL ? 'فشل تحديد الموقع' : 'Failed to get location');
    } finally {
      setIsLocating(false);
    }
  };

  const pickFromGallery = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert(isRTL ? 'تنبيه' : 'Alert', isRTL ? 'نحتاج إذن الوصول للصور' : 'Permission to access gallery is required');
      return;
    }

    let result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsMultipleSelection: true,
      quality: 0.7,
    });

    if (!result.canceled) {
      const uris = result.assets.map(asset => asset.uri);
      setMediaFiles([...mediaFiles, ...uris]);
    }
  };

  const takePhoto = async () => {
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert(isRTL ? 'تنبيه' : 'Alert', isRTL ? 'نحتاج إذن الوصول للكاميرا' : 'Permission to access camera is required');
      return;
    }

    let result = await ImagePicker.launchCameraAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.7,
    });

    if (!result.canceled) {
      const uris = result.assets.map(asset => asset.uri);
      setMediaFiles([...mediaFiles, ...uris]);
    }
  };

  // Simple, mobile-friendly chooser: camera vs gallery.
  const pickImage = () => {
    Alert.alert(
      isRTL ? 'إضافة صورة' : 'Add photo',
      isRTL ? 'اختر طريقة إضافة الصورة' : 'Choose how to add the photo',
      [
        { text: isRTL ? 'التقاط صورة' : 'Take Photo', onPress: takePhoto },
        { text: isRTL ? 'اختيار من المعرض' : 'Choose from Gallery', onPress: pickFromGallery },
        { text: isRTL ? 'إلغاء' : 'Cancel', style: 'cancel' },
      ]
    );
  };

  const toggleAddon = (
    list: AddonItem[],
    setList: (v: AddonItem[]) => void,
    item: AddonItem
  ) => {
    if (list.some((x) => x.id === item.id)) {
      setList(list.filter((x) => x.id !== item.id));
    } else {
      setList([...list, item]);
    }
  };

  const [submitStage, setSubmitStage] = useState<'idle' | 'uploading' | 'creating'>('idle');

  const handleSubmit = async () => {
    if (!user) {
      Alert.alert(isRTL ? 'تنبيه' : 'Login Required', isRTL ? 'يجب تسجيل الدخول أولاً' : 'Please login first');
      router.replace('/login-otp');
      return;
    }
    const deviceBrandValue = isOtherDevice ? otherDeviceName.trim() : selectedBrand?.name;
    const deviceModelValue = isOtherDevice ? otherDeviceModel.trim() : selectedModel;
    if (!deviceBrandValue || !deviceModelValue || !selectedIssue) {
      Alert.alert(isRTL ? 'تنبيه' : 'Alert', isRTL ? 'الرجاء استكمال جميع الخطوات' : 'Please complete all steps');
      return;
    }
    // Drop-off / handoff: the customer brings the device to our service
    // center, so no customer location is collected or required.
    const isHandoff = selectedServiceType === 'personal_handoff';
    if (!isHandoff && !location) {
      Alert.alert(isRTL ? 'تنبيه' : 'Alert', isRTL ? 'الرجاء تحديد الموقع' : 'Please select location');
      return;
    }

    setIsSubmitting(true);
    tapLight();
    try {
      // 1. Upload media first so the URLs end up in the order row
      let mediaUrls: string[] = [];
      if (mediaFiles.length > 0) {
        setSubmitStage('uploading');
        mediaUrls = await uploadOrderMedia(user.id, mediaFiles);
      }

      // 2. Compose description: prefer Arabic name in Arabic UI, fall back to English
      setSubmitStage('creating');
      const issueName = selectedIssues
        .map((i) => (isRTL ? i.nameAr : i.name))
        .join(isRTL ? ' + ' : ' + ');
      const composedDescription = issueDescription
        ? `${issueName}: ${issueDescription}`
        : issueName;

      const baseEstimate = selectedIssues.reduce((sum, i) => sum + (i.estimatedPrice ?? 0), 0);
      const finalEstimate = Math.max(0, estimatedTotal - discountSaving);

      const orderData = {
        device_brand: deviceBrandValue,
        device_model: deviceModelValue,
        issue_description: composedDescription,
        service_type: selectedServiceType as 'mobile' | 'pickup' | 'personal_handoff',
        // Stored separately so the DB can evolve without us re-shuffling
        // service_type semantics. See migration `2026_05_20_phase2_*`.
        fulfillment_type: selectedServiceType as 'mobile' | 'pickup' | 'personal_handoff',
        service_id: selectedIssue.id,
        address: isHandoff
          ? (isRTL ? 'تسليم باليد في مركز الخدمة' : 'Drop-off at the service center')
          : (address || `${location.latitude.toFixed(5)}, ${location.longitude.toFixed(5)}`),
        latitude: isHandoff ? null : location.latitude,
        longitude: isHandoff ? null : location.longitude,
        notes: issueDescription || undefined,
        media_urls: mediaUrls,
        estimated_price: finalEstimate,
        customer_phone: (userProfile as any)?.phone,
        spare_part_quality: sparePartQuality,
        discount_code: discountSaving > 0 ? appliedCode?.code : undefined,
        discount_amount: discountSaving,
        accessories: selectedAccessories,
        protection_addons: selectedProtection,
      };

      const result = await createOrder(orderData);

      if (!result) throw new Error('Failed to create request');

      const pointsEarned = pointsForSpend(baseEstimate + deliveryFee);

      // Best-effort persistence of delivery + loyalty snapshot. These columns
      // arrive with a pending migration; until then this update silently
      // no-ops so the (already-created) order is never affected.
      const commitmentFeeOnOrder = commitmentDue;
      supabase
        .from('orders')
        .update({
          delivery_region: selectedCityRegion?.code ?? null,
          delivery_area: selectedCity?.name_en ?? null,
          delivery_fee: deliveryFee,
          // Preferred method chosen in the wizard (e.g. 'cod') — lets the
          // order-details screen skip the "complete payment" push for
          // cash-on-delivery orders.
          payment_method: prefMethod ?? null,
          loyalty_points_earned: pointsEarned,
          commitment_fee: commitmentFeeOnOrder,
        })
        .eq('id', result.id)
        .then(({ error }) => {
          if (error) logger.warn('delivery/loyalty columns not ready (expected during rollout)', error);
        });

      if (appliedCode && discountSaving > 0) {
        // Best-effort: record the redemption for admin reporting & per-user
        // limit enforcement on subsequent attempts. Failure here doesn't
        // unwind the order — the customer already got the discounted price.
        recordDiscountRedemption(
          appliedCode.id,
          user.id,
          result.id,
          discountSaving
        ).catch((e) => logger.warn('record redemption failed', e));
      }


      // 3. Best-effort technician notification — never blocks success
      const cityMatch = address?.match(/,\s*([^,]+)$/);
      const targetCity = cityMatch ? cityMatch[1].trim() : 'Riyadh';
      notifyAudience('technicians', {
        title: 'طلب صيانة جديد! 🛠️',
        body: `طلب جديد: ${deviceName(orderData.device_brand, orderData.device_model)}`,
        data: {
          type: 'new_order',
          orderId: result.id,
          city: targetCity,
        },
      }).catch((e) => logger.warn('notify technicians failed', e));

      setIsSent(true);
      setIsSubmitting(false);
      setSubmitStage('idle');
      Alert.alert(
        isRTL ? 'تم بنجاح ✓' : 'Success ✓',
        isRTL
          ? 'تم إرسال طلبك للفنيين القريبين. ستصلك عروض أسعارهم وأنت تختار الأنسب.'
          : "Your request reached nearby technicians. Their offers will arrive shortly — you pick the one you like.",
        [
          {
            text: isRTL ? 'عرض العروض' : 'View offers',
            onPress: () =>
              router.replace({ pathname: '/order-offers', params: { orderId: result.id } } as any),
          },
          { text: isRTL ? 'طلباتي' : 'My orders', onPress: () => router.replace('/(customer)/orders') },
        ]
      );
    } catch (error: any) {
      logger.error('Submit error', error);
      setIsSubmitting(false);
      setSubmitStage('idle');
      Alert.alert(
        isRTL ? 'لم يُرسل الطلب' : 'Request not sent',
        isRTL
          ? `${getFriendlyError(error, language)}. بياناتك محفوظة في الشاشة، حاول مرة أخرى.`
          : `${getFriendlyError(error, language)}. Your answers are still here, please try again.`
      );
    }
  };

  const renderEmptyState = (text: string) => (
    <EmptyState icon="magnify-close" title={text} />
  );

  const completed = [
    !!selectedServiceType,
    !!selectedDeviceType,
    isOtherDevice ? !!otherDeviceName.trim() : !!selectedBrand,
    isOtherDevice ? !!otherDeviceModel.trim() : !!selectedModel,
    !!selectedIssue,
    true, // details are optional
    // Hand-off needs no customer location.
    selectedServiceType === 'personal_handoff' || (!!location && selectedCityAvailable),
    true, // the payment choice is only a preference
  ];
  const isAllCompleted = completed.every(Boolean);
  const canGoNext = completed[currentStep] && !isSent;

  const goToStep = (step: number) => {
    if (advanceTimer.current) clearTimeout(advanceTimer.current);
    if (step === REQUEST_STEP.review) setIsEditing(false);
    setCurrentStep(step);
  };

  const goNext = () =>
    goToStep(nextRequestStep({
      current: currentStep,
      completed,
      isEditing,
      isDevicePreset: !!initialDeviceType,
    }));

  const goBack = () => {
    if (isSubmitting) return;
    if (isEditing && isAllCompleted) return goToStep(REQUEST_STEP.review);
    if (currentStep > 0) return goToStep(currentStep - 1);
    router.back();
  };

  const editStep = (step: number) => {
    setIsEditing(true);
    setCurrentStep(step);
  };

  // Single-choice steps move on by themselves. The timer calls the latest
  // goNext, which already knows about the choice just made.
  const goNextRef = useRef(goNext);
  goNextRef.current = goNext;
  const advanceSoon = () => {
    if (advanceTimer.current) clearTimeout(advanceTimer.current);
    advanceTimer.current = setTimeout(() => goNextRef.current(), AUTO_ADVANCE_MS);
  };

  const clearDeviceAnswers = () => {
    setSelectedModel(null);
    setModelSearch('');
  };

  const chooseDeviceType = (id: string) => {
    if (id !== selectedDeviceType) {
      setSelectedDeviceType(id);
      setSelectedBrand(null);
      setBrandSearch('');
      clearDeviceAnswers();
      setSelectedIssues([]);
      setIssueSearch('');
      setSelectedAccessories([]);
    }
    advanceSoon();
  };

  const chooseBrand = (brand: Brand) => {
    if (brand.name !== selectedBrand?.name) {
      setSelectedBrand(brand);
      clearDeviceAnswers();
    }
    Keyboard.dismiss();
    advanceSoon();
  };

  const chooseModel = (model: string) => {
    setSelectedModel(model);
    Keyboard.dismiss();
    advanceSoon();
  };

  // The phone's own back gesture or button goes back one step too, instead of
  // closing the request and losing the answers.
  usePreventRemove(!isSent && (currentStep > 0 || (isEditing && isAllCompleted)), ({ data }) => {
    if (data.action.type === 'GO_BACK' || data.action.type === 'POP') goBack();
    else navigation.dispatch(data.action);
  });

  const isAutoAdvanceStep =
    currentStep === REQUEST_STEP.device ||
    (!isOtherDevice && (currentStep === REQUEST_STEP.brand || currentStep === REQUEST_STEP.model));
  const canReturnToReview =
    isEditing && isAllCompleted && !(isOtherDevice && currentStep === REQUEST_STEP.brand);
  const isLastStep = currentStep === REQUEST_STEP.review;

  const reviewRows = [
    {
      step: REQUEST_STEP.device,
      label: isRTL ? 'الجهاز' : 'Device',
      value: isOtherDevice
        ? `${otherDeviceName} ${otherDeviceModel}`
        : deviceName(selectedBrand?.name ?? '', selectedModel ?? ''),
    },
    {
      step: REQUEST_STEP.issue,
      label: selectedIssues.length > 1 ? (isRTL ? 'الأعطال' : 'Issues') : (isRTL ? 'العطل' : 'Issue'),
      value: selectedIssues.map((i) => (isRTL ? i.nameAr : i.name)).join(isRTL ? '، ' : ', '),
    },
    {
      step: REQUEST_STEP.service,
      label: isRTL ? 'الخدمة' : 'Service',
      value: SERVICE_TYPES.find((t) => t.id === selectedServiceType)?.[isRTL ? 'name' : 'nameEn'] ?? '',
    },
    {
      step: REQUEST_STEP.details,
      label: isRTL ? 'جودة قطعة الغيار' : 'Spare-part quality',
      value: SPARE_PART_LABELS[sparePartQuality][isRTL ? 'ar' : 'en'],
    },
    {
      step: REQUEST_STEP.location,
      label: isRTL ? 'العنوان' : 'Address',
      value: selectedServiceType === 'personal_handoff'
        ? (isRTL ? 'مركز Fixate' : 'Fixate center')
        : address || (isRTL ? 'الموقع المحدد على الخريطة' : 'The spot picked on the map'),
    },
  ];

  return (
    <SafeAreaView style={styles.container}>
      <ScreenHeader
        title={isRTL ? 'طلب صيانة' : 'Repair Request'}
        onBack={goBack}
      />

      {/* Progress bar — segments fill in the reading direction (RTL ⇒ from
          the right) and always reflect the real current step. */}
      <View style={styles.stepperContainer}>
        <View style={styles.progressLabelRow}>
          <Text style={styles.progressStepName} numberOfLines={1}>
            {STEPS[currentStep] ?? ''}
          </Text>
          <Text style={styles.progressCount}>
            {isRTL
              ? `الخطوة ${currentStep + 1} من ${STEPS.length}`
              : `Step ${currentStep + 1} of ${STEPS.length}`}
          </Text>
        </View>
        <View style={styles.progressTrack}>
          {STEPS.map((_, index) => (
            <View
              key={index}
              style={[
                styles.progressSegment,
                index <= currentStep && styles.progressSegmentActive,
              ]}
            />
          ))}
        </View>
      </View>

      <Animated.View style={[styles.content, { opacity: fadeAnim, transform: [{ translateY: slideAnim }] }]}>
        {currentStep === 0 && (
          <ScrollView>
            <Text style={styles.sectionTitle}>{isRTL ? 'اختر نوع الخدمة' : 'Select Service Type'}</Text>
            {enabledServiceTypes.length === 0 && (
              <View style={[styles.payNotice, { marginTop: 8 }]}>
                <MaterialCommunityIcons name="information-outline" size={18} color={COLORS.primary} />
                <Text style={styles.payNoticeText}>
                  {isRTL
                    ? 'لا توجد خدمات متاحة حالياً. الرجاء المحاولة لاحقاً.'
                    : 'No services are currently available. Please try again later.'}
                </Text>
              </View>
            )}
            {enabledServiceTypes.map((type) => (
              <PressableScale
                key={type.id}
                to={0.985}
                style={selectedServiceType === type.id ? [styles.serviceCard, styles.selectedCard] : styles.serviceCard}
                onPress={() => setSelectedServiceType(type.id)}
                accessibilityRole="button"
                accessibilityLabel={isRTL ? `${type.name}. ${type.description}` : `${type.nameEn}. ${type.descriptionEn}`}
                accessibilityState={{ selected: selectedServiceType === type.id }}
              >
                <View style={[styles.optionIcon, selectedServiceType === type.id && styles.optionIconActive]}>
                  <MaterialCommunityIcons name={type.icon as any} size={24} color={selectedServiceType === type.id ? '#fff' : COLORS.primary} />
                </View>
                <View style={styles.serviceInfo}>
                  <Text style={styles.serviceName}>{isRTL ? type.name : type.nameEn}</Text>
                  <Text style={styles.serviceDesc}>{isRTL ? type.description : type.descriptionEn}</Text>
                </View>
              </PressableScale>
            ))}
          </ScrollView>
        )}

        {currentStep === 1 && (
          <ScrollView>
            <Text style={styles.sectionTitle}>{isRTL ? 'اختر نوع الجهاز' : 'Select Device Type'}</Text>
            <View style={styles.deviceGrid}>
              {DEVICE_TYPES.map((device) => (
                <PressableScale
                  key={device.id}
                  to={0.97}
                  style={selectedDeviceType === device.id ? [styles.deviceCard, styles.selectedCard] : styles.deviceCard}
                  onPress={() => {
                    if (device.available) {
                      chooseDeviceType(device.id);
                    } else {
                      Alert.alert(isRTL ? 'قريباً' : 'Coming Soon', isRTL ? 'هذه الخدمة ستتوفر قريباً' : 'This service will be available soon');
                    }
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`${isRTL ? device.name : device.nameEn}${device.available ? '' : isRTL ? '، قريباً' : ', coming soon'}`}
                  accessibilityState={{ selected: selectedDeviceType === device.id }}
                >
                  <View style={[styles.optionIcon, selectedDeviceType === device.id && styles.optionIconActive]}>
                    <MaterialCommunityIcons name={device.icon as any} size={24} color={selectedDeviceType === device.id ? '#fff' : COLORS.primary} />
                  </View>
                  <Text style={styles.deviceName}>{isRTL ? device.name : device.nameEn}</Text>
                  {!device.available && <View style={styles.comingSoonBadge}><Text style={styles.comingSoonText}>{isRTL ? 'قريباً' : 'Soon'}</Text></View>}
                </PressableScale>
              ))}
            </View>
          </ScrollView>
        )}

        {currentStep === 2 && isOtherDevice && (
          <ScrollView>
            <Text style={styles.sectionTitle}>{isRTL ? 'اسم الجهاز' : 'Device name'}</Text>
            <TextInput
              style={[styles.textArea, { height: 52, padding: 14 }]}
              placeholder={isRTL ? 'مثال: مكنسة روبوت، راوتر، كاميرا...' : 'e.g. Robot vacuum, Router, Camera...'}
              placeholderTextColor={COLORS.gray}
              value={otherDeviceName}
              onChangeText={setOtherDeviceName}
            />
          </ScrollView>
        )}

        {currentStep === 3 && isOtherDevice && (
          <ScrollView>
            <Text style={styles.sectionTitle}>{isRTL ? 'الموديل' : 'Device model'}</Text>
            <TextInput
              style={[styles.textArea, { height: 52, padding: 14 }]}
              placeholder={isRTL ? 'الموديل أو رقم الطراز' : 'Model or part number'}
              placeholderTextColor={COLORS.gray}
              value={otherDeviceModel}
              onChangeText={setOtherDeviceModel}
            />
          </ScrollView>
        )}

        {currentStep === 2 && !isOtherDevice && (
          <View style={{ flex: 1 }}>
            <View style={styles.searchBar}>
              <Ionicons name="search" size={20} color={COLORS.gray} />
              <TextInput
                placeholder={isRTL ? 'ابحث عن الماركة...' : 'Search brand...'}
                style={styles.searchInput}
                placeholderTextColor={COLORS.gray}
                value={brandSearch}
                maxLength={60}
                autoCorrect={false}
                onChangeText={setBrandSearch}
              />
            </View>
            {/* BUG-05 — proper 2-column responsive grid. The previous
                ScrollView + flex-wrap squeezed 3 cards per row, which on
                Android rounded down to two tall stacked columns. A FlatList
                with numColumns gives a deterministic grid on both platforms. */}
            <FlatList
              data={filteredBrands}
              keyExtractor={(brand) => brand.id}
              numColumns={2}
              columnWrapperStyle={{ gap: 12, flexDirection: isRTL ? 'row-reverse' : 'row' }}
              // The card width is (width - 44) / 2, which already budgets for
              // the 16px margins supplied by the parent `content` padding plus
              // the 12px gap — exactly like the device-type grid. Adding a
              // second horizontal padding here over-widened the row and clipped
              // the leftmost card, so only vertical padding lives on the list.
              contentContainerStyle={{ gap: 12, paddingBottom: 24 }}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              ListFooterComponent={
                <NotListedHint
                  query={brandSearch}
                  hasMatches={filteredBrands.length > 0}
                  onUse={(name) => chooseBrand({ id: 'custom', name, models: [] })}
                />
              }
              renderItem={({ item: brand }) => (
                <PressableScale
                  to={0.97}
                  style={selectedBrand?.id === brand.id ? [styles.brandCard, styles.selectedCard] : styles.brandCard}
                  onPress={() => chooseBrand(brand)}
                  accessibilityRole="button"
                  accessibilityLabel={brand.name}
                  accessibilityState={{ selected: selectedBrand?.id === brand.id }}
                >
                  {selectedBrand?.id === brand.id && (
                    <View style={styles.brandCheck}>
                      <Ionicons name="checkmark-circle" size={18} color={COLORS.primary} />
                    </View>
                  )}
                  <View style={styles.brandLogoContainer}>
                    <BrandLogo brandId={brand.id} name={brand.name} size={34} />
                  </View>
                  <Text style={styles.brandNameText} numberOfLines={1}>{brand.name}</Text>
                </PressableScale>
              )}
            />
          </View>
        )}

        {currentStep === 3 && !isOtherDevice && (
          <View style={{ flex: 1 }}>
            <View style={styles.searchBar}>
              <Ionicons name="search" size={20} color={COLORS.gray} />
              <TextInput
                placeholder={isRTL ? 'ابحث عن الموديل...' : 'Search model...'}
                style={styles.searchInput}
                placeholderTextColor={COLORS.gray}
                value={modelSearch}
                maxLength={60}
                autoCorrect={false}
                onChangeText={setModelSearch}
              />
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              {filteredModels.map((model) => (
                <PressableScale
                  key={model}
                  to={0.985}
                  style={selectedModel === model ? [styles.listItem, styles.selectedListItem] : styles.listItem}
                  onPress={() => chooseModel(model)}
                  accessibilityRole="button"
                  accessibilityLabel={model}
                  accessibilityState={{ selected: selectedModel === model }}
                >
                  <Text style={[styles.listItemText, selectedModel === model && styles.selectedListItemText]}>{model}</Text>
                  {selectedModel === model && <Ionicons name="checkmark-circle" size={24} color={COLORS.primary} />}
                </PressableScale>
              ))}
              <NotListedHint hasMatches={filteredModels.length > 0} query={modelSearch} onUse={chooseModel} />
            </ScrollView>
          </View>
        )}

        {currentStep === 4 && (
          <View style={{ flex: 1 }}>
            <View style={styles.searchBar}>
              <Ionicons name="search" size={20} color={COLORS.gray} />
              <TextInput 
                placeholder={isRTL ? 'ابحث عن العطل...' : 'Search issue...'}
                style={styles.searchInput}
                placeholderTextColor={COLORS.gray}
                value={issueSearch}
                onChangeText={setIssueSearch}
              />
            </View>
            <View style={[styles.payNotice, { marginBottom: 12 }]}>
              <MaterialCommunityIcons name="information-outline" size={18} color={COLORS.primary} />
              <Text style={styles.payNoticeText}>
                {isRTL
                  ? 'يمكنك اختيار أكثر من عطل لنفس الجهاز.'
                  : 'You can select more than one issue for the same device.'}
              </Text>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              {filteredIssues.length > 0 ? filteredIssues.map((issue) => {
                const isPicked = selectedIssues.some((i) => i.id === issue.id);
                return (
                <PressableScale
                  key={issue.id}
                  to={0.985}
                  style={isPicked ? [styles.issueCard, styles.selectedCard] : styles.issueCard}
                  onPress={() => toggleIssue(issue)}
                  accessibilityRole="checkbox"
                  accessibilityLabel={isRTL ? issue.nameAr : issue.name}
                  accessibilityState={{ checked: isPicked }}
                >
                  <View style={[styles.issueIcon, isPicked && styles.optionIconActive]}>
                    <MaterialCommunityIcons name={issue.icon as any} size={22} color={isPicked ? '#fff' : COLORS.primary} />
                  </View>
                  <Text style={styles.issueName}>{isRTL ? issue.nameAr : issue.name}</Text>
                  <Ionicons
                    name={isPicked ? 'checkmark-circle' : 'ellipse-outline'}
                    size={24}
                    color={isPicked ? COLORS.primary : tc.textLight}
                  />
                </PressableScale>
                );
              }) : renderEmptyState(isRTL ? 'لا توجد نتائج' : 'No results found')}
            </ScrollView>
          </View>
        )}

        {currentStep === 5 && (
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              <Text style={styles.sectionTitle}>{isRTL ? 'وصف العطل (اختياري)' : 'Describe the issue (optional)'}</Text>
              <TextInput
                style={[styles.textArea, { minHeight: 104 }]}
                placeholder={isRTL ? 'مثال: الشاشة مكسورة من الزاوية واللمس لا يعمل' : 'e.g. The screen is cracked and touch stopped working'}
                placeholderTextColor={COLORS.gray}
                multiline
                numberOfLines={4}
                value={issueDescription}
                onChangeText={setIssueDescription}
                textAlignVertical="top"
              />

              <Text style={[styles.sectionTitle, { marginTop: 24 }]}>{isRTL ? 'صور العطل (اختياري)' : 'Photos of the issue (optional)'}</Text>
              <View style={styles.mediaContainer}>
                <AnimatedTouchable style={styles.addMediaButton} onPress={pickImage} accessibilityRole="button" accessibilityLabel={isRTL ? 'إضافة صورة' : 'Add photo'}>
                  <Ionicons name="camera-outline" size={28} color={COLORS.gray} />
                  <Text style={styles.addMediaText}>{isRTL ? 'إضافة' : 'Add'}</Text>
                </AnimatedTouchable>
                {mediaFiles.map((uri, index) => (
                  <View key={index} style={styles.mediaWrapper}>
                    <Image source={{ uri }} style={styles.mediaThumb} />
                    <AnimatedTouchable accessibilityLabel={isRTL ? 'إزالة الصورة' : 'Remove photo'}
                      style={styles.removeMediaBtn}
                      onPress={() => setMediaFiles(mediaFiles.filter((_, i) => i !== index))}
                    >
                      <Ionicons name="close-circle" size={20} color={COLORS.error} />
                    </AnimatedTouchable>
                  </View>
                ))}
              </View>

              {/* Spare-part quality selector — applies a multiplier to the
                  base estimate so customers can see the price difference. */}
              <Text style={[styles.sectionTitle, { marginTop: 24 }]}>
                {isRTL ? 'جودة قطعة الغيار' : 'Spare-part quality'}
              </Text>
              <View style={{ gap: 8 }}>
                {(['original', 'high_quality', 'economy'] as SparePartQuality[]).map((q) => {
                  const selected = sparePartQuality === q;
                  // Friendly badges replace explicit numbers so customers
                  // aren't scared away by a high screen-replacement figure.
                  // The actual price difference still flows into the offers
                  // technicians submit on the request.
                  const badge =
                    q === 'original'
                      ? { ar: 'الجودة الأعلى', en: 'Top quality', color: '#10b981' }
                      : q === 'high_quality'
                      ? { ar: 'موصى به', en: 'Recommended', color: '#3b82f6' }
                      : { ar: 'الأوفر', en: 'Best value', color: '#f59e0b' };
                  return (
                    <AnimatedTouchable
                      key={q}
                      onPress={() => setSparePartQuality(q)}
                      style={{
                        borderWidth: selected ? 2 : 1,
                        borderColor: selected ? COLORS.primary : COLORS.border,
                        backgroundColor: selected ? COLORS.lightGreen : COLORS.card,
                        borderRadius: 14,
                        padding: 12,
                      }}
                    >
                      <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Text style={{ fontWeight: '700', color: COLORS.text, fontSize: 15, textAlign: isRTL ? 'right' : 'left' }}>
                          {isRTL ? SPARE_PART_LABELS[q].ar : SPARE_PART_LABELS[q].en}
                        </Text>
                        <View style={{ backgroundColor: badge.color + '20', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 }}>
                          <Text style={{ color: badge.color, fontWeight: '700', fontSize: 11 }}>
                            {isRTL ? badge.ar : badge.en}
                          </Text>
                        </View>
                      </View>
                      <Text style={{ color: COLORS.gray, fontSize: 12, marginTop: 6, lineHeight: 18, textAlign: isRTL ? 'right' : 'left' }}>
                        {isRTL ? SPARE_PART_DESCRIPTIONS[q].ar : SPARE_PART_DESCRIPTIONS[q].en}
                      </Text>
                    </AnimatedTouchable>
                  );
                })}
              </View>

              {/* Smart initial estimate — honest framing: a configurable,
                  Saudi-market-oriented starting estimate, NOT a final or
                  guaranteed price. Technicians still send their own offers. */}
              {estimate && (
                <View
                  style={{
                    marginTop: 24,
                    borderRadius: 14,
                    borderWidth: 1,
                    borderColor: COLORS.primary + '55',
                    backgroundColor: COLORS.lightGreen,
                    padding: 14,
                    gap: 6,
                  }}
                >
                  <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 8 }}>
                    <MaterialCommunityIcons name="calculator-variant-outline" size={20} color={COLORS.primary} />
                    <Text style={{ color: COLORS.text, fontWeight: '700', fontSize: 14 }}>
                      {isRTL ? 'السعر التقديري المبدئي' : 'Estimated starting price'}
                    </Text>
                  </View>
                  <Text style={{ color: COLORS.primary, fontWeight: '700', fontSize: 18, textAlign: isRTL ? 'right' : 'left' }}>
                    {formatEstimate(estimate, isRTL ? 'ar' : 'en')}
                  </Text>
                  <Text style={{ color: COLORS.gray, fontSize: 12, lineHeight: 18, textAlign: isRTL ? 'right' : 'left' }}>
                    {isRTL
                      ? 'هذا تقدير مبدئي وليس سعراً نهائياً — سيرسل لك الفنيون القريبون عروض أسعارهم وأنت تختار الأنسب.'
                      : 'This is an initial estimate, not a final price — nearby technicians will send their own offers and you pick the best one.'}
                  </Text>
                </View>
              )}

              {/* Accessories and protection packages: optional extras. */}
              <Text style={[styles.sectionTitle, { marginTop: 24 }]}>
                {isRTL ? 'إضافات (اختياري)' : 'Extras (optional)'}
              </Text>
              <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', flexWrap: 'wrap', gap: 8, paddingBottom: 24 }}>
                {[
                  ...accessoryCatalog.map((item) => ({ item, list: selectedAccessories, setList: setSelectedAccessories })),
                  ...protectionCatalog.map((item) => ({ item, list: selectedProtection, setList: setSelectedProtection })),
                ].map(({ item, list, setList }) => {
                  const selected = list.some((x) => x.id === item.id);
                  return (
                    <AnimatedTouchable
                      key={item.id}
                      onPress={() => toggleAddon(list, setList, item)}
                      accessibilityRole="checkbox"
                      accessibilityLabel={isRTL ? item.name_ar : item.name_en}
                      accessibilityState={{ checked: selected }}
                      style={{
                        flexDirection: isRTL ? 'row-reverse' : 'row',
                        alignItems: 'center',
                        gap: 6,
                        borderWidth: 1,
                        borderColor: selected ? COLORS.primary : COLORS.border,
                        backgroundColor: selected ? COLORS.lightGreen : COLORS.card,
                        borderRadius: 999,
                        paddingHorizontal: 14,
                        paddingVertical: 11,
                      }}
                    >
                      {selected && <Ionicons name="checkmark" size={14} color={COLORS.primary} />}
                      <Text style={{ color: selected ? COLORS.primary : COLORS.text, fontWeight: '600', fontSize: 14 }}>
                        {isRTL ? item.name_ar : item.name_en}
                      </Text>
                    </AnimatedTouchable>
                  );
                })}
              </View>
            </ScrollView>
          </KeyboardAvoidingView>
        )}

        {currentStep === 6 && selectedServiceType === 'personal_handoff' && (
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 24 }} showsVerticalScrollIndicator={false}>
            <Text style={styles.sectionTitle}>{isRTL ? 'تسليم الجهاز' : 'Drop off your device'}</Text>
            <View style={styles.payNotice}>
              <MaterialCommunityIcons name="information-outline" size={18} color={COLORS.primary} />
              <Text style={styles.payNoticeText}>
                {isRTL
                  ? 'اخترت التسليم باليد، لذلك ستُحضر جهازك إلى مركز الخدمة. لا حاجة لتحديد موقعك على الخريطة.'
                  : "You chose hand-delivery, so you'll bring your device to our service center — no map location is needed."}
              </Text>
            </View>
            <View style={{ marginTop: 12 }}>
              <ServiceCenterCard isRTL={isRTL} COLORS={COLORS} />
            </View>
          </ScrollView>
        )}

        {currentStep === 6 && selectedServiceType !== 'personal_handoff' && (
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 24 }} showsVerticalScrollIndicator={false}>
            <Text style={styles.sectionTitle}>{isRTL ? 'حدد موقعك' : 'Set Your Location'}</Text>

            {/* Place search — moves the map; pin-drag confirmation below is unchanged. */}
            <View style={styles.placeSearchRow}>
              <Ionicons name="search" size={18} color={COLORS.gray} />
              <TextInput
                style={styles.placeSearchInput}
                value={placeQuery}
                onChangeText={(t) => {
                  setPlaceQuery(t);
                  if (placeSearchError) setPlaceSearchError(null);
                }}
                placeholder={isRTL ? 'ابحث عن حي، شارع أو معلم…' : 'Search for an area, street or landmark…'}
                placeholderTextColor={COLORS.gray}
                returnKeyType="search"
                onSubmitEditing={handlePlaceSearch}
                textAlign={isRTL ? 'right' : 'left'}
              />
              {isSearchingPlace ? (
                <ActivityIndicator size="small" color={COLORS.primary} />
              ) : placeQuery.trim() ? (
                <>
                  <TouchableOpacity
                    onPress={() => {
                      suppressAutoSearchRef.current = true;
                      setPlaceQuery('');
                      setPlaceResults([]);
                      setPlaceSearchError(null);
                    }}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    accessibilityRole="button"
                    accessibilityLabel={isRTL ? 'مسح البحث' : 'Clear search'}
                  >
                    <Ionicons name="close-circle" size={20} color={COLORS.gray} />
                  </TouchableOpacity>
                  <TouchableOpacity accessibilityLabel={isRTL ? 'بحث' : 'Search'} onPress={handlePlaceSearch} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                    <Ionicons name={isRTL ? 'arrow-back-circle' : 'arrow-forward-circle'} size={24} color={COLORS.primary} />
                  </TouchableOpacity>
                </>
              ) : null}
            </View>
            {placeSearchError ? <Text style={styles.placeSearchError}>{placeSearchError}</Text> : null}

            {/* Search results — tapping one moves the map there; the customer
                can still fine-tune by dragging the pin afterwards. */}
            {placeResults.length > 0 && (
              <View style={styles.placeResultsCard}>
                {placeResults.map((place, index) => (
                  <TouchableOpacity
                    key={`${place.latitude},${place.longitude},${index}`}
                    style={[styles.placeResultRow, index > 0 && styles.placeResultDivider]}
                    onPress={() => selectPlace(place)}
                    accessibilityRole="button"
                  >
                    <Ionicons name="location-outline" size={18} color={COLORS.primary} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.placeResultName} numberOfLines={1}>
                        {place.name}
                      </Text>
                      {!!place.address && (
                        <Text style={styles.placeResultAddress} numberOfLines={1}>
                          {place.address}
                        </Text>
                      )}
                    </View>
                    <Ionicons name={isRTL ? 'chevron-back' : 'chevron-forward'} size={16} color={COLORS.gray} />
                  </TouchableOpacity>
                ))}
              </View>
            )}

            <View style={[styles.mapContainer, { height: 280 }]}>
              {location && location.latitude && location.longitude ? (
                <OsmMap
                  ref={mapRef}
                  latitude={location.latitude}
                  longitude={location.longitude}
                  zoom={16}
                  interactive
                  // Tap-to-place is Android-only; iOS keeps drag-only behaviour.
                  tapToPlace={Platform.OS === 'android'}
                  onReady={() => setMapReady(true)}
                  onMoveEnd={(lat, lng) => applyPickedLocation(lat, lng)}
                  style={styles.map}
                />
              ) : (
                <View style={styles.mapPlaceholder}>
                  <MaterialCommunityIcons name="map-marker-radius" size={64} color={COLORS.gray} />
                  <Text style={styles.mapPlaceholderText}>{isRTL ? (isLocating ? 'جاري تحديد موقعك...' : 'ابحث عن عنوانك أو استخدم موقعك الحالي') : (isLocating ? 'Finding your location...' : 'Search for your address or use your current location')}</Text>
                </View>
              )}

              {/* Drag hint overlays the map. The centre pin is drawn by the
                  map itself (Leaflet), so no separate RN pin is needed. */}
              {mapReady && location && (
                <View pointerEvents="none" style={styles.dragHint}>
                  <Ionicons name="hand-left-outline" size={14} color="#fff" />
                  <Text style={styles.dragHintText}>
                    {Platform.OS === 'android'
                      ? (isRTL ? 'اسحب أو اضغط على الخريطة لتحديد الموقع' : 'Tap or drag the map to set location')
                      : (isRTL ? 'اسحب الخريطة لتحديد الموقع' : 'Drag the map to set location')}
                  </Text>
                </View>
              )}

              {!mapReady && location && (
                <View style={[styles.mapPlaceholder, { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }]}>
                  <GearLoader size={48} />
                </View>
              )}

              <AnimatedTouchable
                style={location ? styles.locateIconButton : styles.locationButton}
                accessibilityRole="button"
                accessibilityLabel={isRTL ? 'تحديد موقعي الحالي' : 'Use my current location'}
                onPress={handleLocationRequest}
                disabled={isLocating}
              >
                {isLocating ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <>
                    <Ionicons name="locate" size={24} color="#fff" />
                    {!location && (
                      <Text style={styles.locationButtonText}>{isRTL ? 'تحديد موقعي الحالي' : 'Use my current location'}</Text>
                    )}
                  </>
                )}
              </AnimatedTouchable>
            </View>
            {address ? (
              <View style={styles.addressContainer}>
                <Ionicons name="location" size={20} color={COLORS.primary} />
                <Text style={styles.addressText}>{address}</Text>
              </View>
            ) : null}

            {/* Delivery area — Saudi-wide, admin-controlled coverage.
                The serviceable city is auto-detected from the dropped pin;
                the customer no longer picks a region/city manually. */}
            {regionTree.length > 0 && (
              <View style={styles.deliveryCard}>
                <View style={styles.deliveryHeader}>
                  <MaterialCommunityIcons name="truck-delivery-outline" size={20} color={COLORS.primary} />
                  <Text style={styles.deliveryTitle}>
                    {isRTL ? 'منطقة التوصيل' : 'Delivery area'}
                  </Text>
                </View>
                <View style={styles.coverageNotice}>
                  <View style={styles.coverageIconWrap}>
                    <MaterialCommunityIcons
                      name={pinOutsideCoverage ? 'map-marker-off-outline' : 'map-marker-radius'}
                      size={18}
                      color={pinOutsideCoverage ? COLORS.error : COLORS.primary}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.coverageTitle, pinOutsideCoverage && { color: COLORS.error }]}>
                      {pinOutsideCoverage
                        ? (isRTL ? 'خارج نطاق الخدمة' : 'Outside coverage')
                        : selectedCityAvailable
                          ? (isRTL ? 'موقعك ضمن منطقة الخدمة' : 'Inside service area')
                          : (isRTL ? 'حدد موقعك على الخريطة' : 'Drop a pin on the map')}
                    </Text>
                    <Text style={styles.coverageBody}>
                      {pinOutsideCoverage
                        ? (isRTL
                            ? 'موقعك الحالي خارج المناطق المخدومة. حرّك الدبوس داخل منطقة مفعّلة لإكمال الطلب.'
                            : 'Your current pin is outside our enabled service areas. Move the pin into a covered area to continue.')
                        : selectedCityAvailable
                          ? (isRTL ? selectedCity?.name_ar : selectedCity?.name_en)
                          : (isRTL
                            ? 'نكتشف مدينتك تلقائياً من موقع الدبوس على الخريطة.'
                            : 'We auto-detect your city from the pin on the map.')}
                    </Text>
                    {/* Admin-managed coverage message (platform settings). Kept
                        in sync with the "Service-area messaging" admin section. */}
                    {(() => {
                      const msg = (isRTL
                        ? platformSettings?.serviceAreaMessageAr
                        : platformSettings?.serviceAreaMessageEn)?.trim();
                      return msg && !selectedCityAvailable ? (
                        <Text style={[styles.coverageBody, { marginTop: 6, fontStyle: 'italic' }]}>
                          {msg}
                        </Text>
                      ) : null;
                    })()}
                  </View>
                </View>
                {selectedServiceType !== 'personal_handoff' && selectedCityAvailable && (
                  <View style={styles.deliveryFeeRow}>
                    <Text style={styles.summaryLabel}>
                      {isRTL
                        ? (selectedServiceType === 'mobile' ? 'رسوم الفني المتنقل' : 'رسوم التوصيل')
                        : (selectedServiceType === 'mobile' ? 'Mobile-tech fee' : 'Delivery fee')}
                    </Text>
                    <Text style={[styles.summaryValue, { color: COLORS.primary, fontWeight: '700', fontSize: 16 }]}>
                      {isFreeDelivery
                        ? (isRTL ? 'مجاناً' : 'Free')
                        : <>{'\u2066'}<Riyal /> {deliveryFee}{'\u2069'}</>}
                    </Text>
                  </View>
                )}
              </View>
            )}

            {/* Pre-submit review + price details intentionally moved to the
                dedicated Payment step so the customer sees the full invoice
                at the very end, not scattered across earlier steps. */}
          </ScrollView>
        )}

        {currentStep === 7 && (
          <ScrollView
            automaticallyAdjustKeyboardInsets
            keyboardShouldPersistTaps="handled"
            style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 24 }} showsVerticalScrollIndicator={false}>
            <View style={[styles.summaryCard, { marginTop: 0, paddingVertical: 4 }]}>
              {reviewRows.map((row, index) => (
                <TouchableOpacity
                  key={row.step}
                  style={[styles.editRow, index > 0 && styles.editRowDivider]}
                  onPress={() => editStep(row.step)}
                  disabled={isSubmitting}
                  accessibilityRole="button"
                  accessibilityLabel={`${row.label}: ${row.value}`}
                  accessibilityHint={isRTL ? 'اضغط للتعديل' : 'Tap to edit'}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.editRowLabel}>{row.label}</Text>
                    <Text style={styles.editRowValue} numberOfLines={3}>{row.value}</Text>
                  </View>
                  <MaterialCommunityIcons name="pencil-outline" size={20} color={COLORS.primary} />
                </TouchableOpacity>
              ))}
            </View>

            {/* Pre-acceptance cost. The real repair price is the marketplace
                offer the customer accepts, so we never show a repair total
                here. */}
            <View style={[styles.summaryCard, { marginTop: 12 }]}>
              <Text style={styles.summaryTitle}>{isRTL ? 'التكلفة' : 'Cost'}</Text>

              <View style={styles.priceNotice}>
                <MaterialCommunityIcons name="information" size={20} color={COLORS.primary} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.priceNoticeTitle}>
                    {isRTL
                      ? 'السعر يتحدد بالعرض الذي تقبله'
                      : 'The price is set by the offer you accept'}
                  </Text>
                  <Text style={styles.priceNoticeBody}>
                    {isRTL
                      ? 'سيرسل لك الفنيون القريبون عروض أسعارهم، والعرض الذي تقبله هو السعر النهائي المتفق عليه قبل بدء الإصلاح.'
                      : 'Nearby technicians will send you their offers — the one you accept is the final agreed price before any repair begins.'}
                  </Text>
                </View>
              </View>

              {selectedServiceType !== 'personal_handoff' && (deliveryFee > 0 || isFreeDelivery) && (
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>
                    {selectedServiceType === 'mobile'
                      ? (isRTL ? 'رسوم الفني المتنقل' : 'Mobile-tech fee')
                      : (isRTL ? 'رسوم التوصيل' : 'Delivery fee')}
                  </Text>
                  <Text style={styles.summaryValue}>
                    {isFreeDelivery
                      ? (isRTL ? 'مجاناً' : 'Free')
                      : <>{'\u2066'}<Riyal /> {deliveryFee}{'\u2069'}</>}
                  </Text>
                </View>
              )}

              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>{isRTL ? 'رسوم الفحص' : 'Inspection fee'}</Text>
                <Text
                  style={[
                    styles.summaryValue,
                    inspectionFeeDue === 0 && { color: COLORS.primary, fontWeight: '700' },
                  ]}
                >
                  {inspectionFeeDue > 0
                    ? <>{'\u2066'}<Riyal /> {inspectionFeeDue}{'\u2069'}</>
                    : isRTL ? 'مجاني' : 'Free'}
                </Text>
              </View>

              {estimate?.hasEstimate && (
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>{isRTL ? 'سعر الإصلاح' : 'Repair price'}</Text>
                  <Text style={styles.summaryValue}>{formatEstimate(estimate, isRTL ? 'ar' : 'en')}</Text>
                </View>
              )}

              {commitmentDue > 0 && (
                <View style={styles.summaryRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.summaryLabel}>
                      {isRTL ? 'مبلغ التأكيد' : 'Confirmation amount'}
                    </Text>
                    <Text style={styles.costNote}>
                      {isRTL
                        ? 'يُدفع الآن ويُخصم من الفاتورة النهائية'
                        : 'Paid now, deducted from the final bill'}
                    </Text>
                  </View>
                  <Text style={styles.summaryValue}>
                    {'\u2066'}<Riyal /> {commitmentDue}{'\u2069'}
                  </Text>
                </View>
              )}

              <Text style={styles.summaryVatNote}>
                {isRTL ? 'الأسعار شاملة ضريبة القيمة المضافة' : 'Prices include VAT'}
              </Text>

              <View style={{ marginTop: 14 }}>
                <DiscountCodeField
                  value={discountInput}
                  onChangeValue={setDiscountInput}
                  applied={appliedCode}
                  onApply={setAppliedCode}
                  amount={discountSaving}
                  orderTotal={estimatedTotal}
                  userId={user?.id}
                  isFreeDeliveryCode={promoFreeDelivery}
                />
              </View>
            </View>

            {/* Service center — shown for drop-off / personal handoff only. */}
            {selectedServiceType === 'personal_handoff' && (
              <View style={{ marginTop: 12 }}>
                <ServiceCenterCard isRTL={isRTL} COLORS={COLORS} />
              </View>
            )}

            {/* Payment methods — illustrative only. No real payment happens
                here; it is completed on the payment page after the customer
                approves the repair quote. */}
            <Text style={[styles.sectionTitle, { marginTop: 20 }]}>
              {isRTL ? 'طريقة الدفع المفضّلة' : 'Preferred payment method'}
            </Text>
            <View style={styles.payNotice}>
              <MaterialCommunityIcons name="information-outline" size={18} color={COLORS.primary} />
              <Text style={styles.payNoticeText}>
                {isRTL
                  ? 'لن يتم خصم أي مبلغ الآن. يتم الدفع لاحقاً بعد قبولك عرض السعر.'
                  : 'You will not be charged now. Payment happens later, after you accept an offer.'}
              </Text>
            </View>
            <View style={{ gap: 8, marginTop: 4 }}>
              {requestPayMethods.map((pm) => {
                const selected = prefMethod === pm.code;
                return (
                  <AnimatedTouchable
                    key={pm.id}
                    activeOpacity={0.8}
                    disabled={pm.is_coming_soon}
                    onPress={() => setPrefMethod(pm.code)}
                    style={{
                      flexDirection: isRTL ? 'row-reverse' : 'row',
                      alignItems: 'center',
                      gap: 12,
                      borderWidth: selected ? 2 : 1,
                      borderColor: selected ? COLORS.primary : COLORS.border,
                      backgroundColor: selected ? COLORS.lightGreen : COLORS.card,
                      borderRadius: 14,
                      padding: 14,
                      opacity: pm.is_coming_soon ? 0.6 : 1,
                    }}
                  >
                    <MaterialCommunityIcons
                      name={(pm.icon as any) || 'credit-card-outline'}
                      size={24}
                      color={
                        pm.code === 'tabby'
                          ? '#3EB6A0'
                          : pm.code === 'tamara'
                          ? '#E0218A'
                          : COLORS.primary
                      }
                    />
                    <Text style={{ flex: 1, fontWeight: '700', color: COLORS.text, textAlign: isRTL ? 'right' : 'left' }}>
                      {isRTL ? pm.name_ar : pm.name_en}
                    </Text>
                    {pm.is_coming_soon ? (
                      <View style={{ backgroundColor: COLORS.border, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 }}>
                        <Text style={{ fontSize: 10, color: COLORS.gray, fontWeight: '700' }}>
                          {isRTL ? 'قريبًا' : 'Coming Soon'}
                        </Text>
                      </View>
                    ) : selected ? (
                      <Ionicons name="checkmark-circle" size={20} color={COLORS.primary} />
                    ) : null}
                  </AnimatedTouchable>
                );
              })}
            </View>
          </ScrollView>
        )}
      </Animated.View>

      {(!isAutoAdvanceStep || canGoNext) && <View style={styles.footer}>
        <AnimatedTouchable
          style={[styles.nextButton, (!canGoNext || isSubmitting) && { opacity: 0.5 }]}
          onPress={() => {
            tapLight();
            if (isLastStep) handleSubmit();
            else if (canReturnToReview) goToStep(REQUEST_STEP.review);
            else goNext();
          }}
          disabled={!canGoNext || isSubmitting}
          accessibilityRole="button"
          accessibilityState={{ disabled: !canGoNext || isSubmitting, busy: isSubmitting }}
        >
          {isSubmitting ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <ActivityIndicator color="#fff" />
              <Text style={styles.nextButtonText}>
                {submitStage === 'uploading'
                  ? (isRTL ? 'جاري رفع الصور...' : 'Uploading photos...')
                  : (isRTL ? 'جاري الإرسال...' : 'Submitting...')}
              </Text>
            </View>
          ) : (
            <Text style={styles.nextButtonText}>
              {isLastStep
                ? (isRTL ? 'إرسال الطلب' : 'Send request')
                : canReturnToReview
                  ? (isRTL ? 'العودة للمراجعة' : 'Back to review')
                  : (isRTL ? 'التالي' : 'Next')}
            </Text>
          )}
        </AnimatedTouchable>
      </View>}
    </SafeAreaView>
  );
}
