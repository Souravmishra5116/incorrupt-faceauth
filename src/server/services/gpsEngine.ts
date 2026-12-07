export interface GpsPayload {
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number;
  timestampMs?: number;
  isMockProvider?: boolean;
  speedMps?: number;
  permissionStatus?: 'granted' | 'denied' | 'unavailable';
}

export interface GpsRuleConfig {
  gpsEnabled?: boolean;
  gpsRequired: boolean;
  geofenceLat: number | null;
  geofenceLng: number | null;
  geofenceRadiusM: number;
  accuracyThresholdM?: number;
}

export interface GpsEvaluationResult {
  passed: boolean;
  gpsStatus: 'captured' | 'denied' | 'unavailable' | 'disabled';
  mockRiskDetected: boolean;
  distanceMeters: number | null;
  errorCode: string;
  reasons: string[];
  securityAdvisory: string;
}

export function haversineDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function evaluateGpsPolicy(
  config: GpsRuleConfig,
  gps?: GpsPayload
): GpsEvaluationResult {
  const securityAdvisory =
    'GPS is an auxiliary contextual risk signal, never standalone proof of identity; rooted/jailbroken devices or OS mock-location providers can spoof coordinates.';

  if (config.gpsEnabled === false) {
    return {
      passed: true,
      gpsStatus: 'disabled',
      mockRiskDetected: false,
      distanceMeters: null,
      errorCode: '',
      reasons: [],
      securityAdvisory,
    };
  }

  const hasCoords =
    Boolean(gps) && typeof gps?.latitude === 'number' && typeof gps?.longitude === 'number';

  if (!config.gpsRequired && !hasCoords) {
    return {
      passed: true,
      gpsStatus: gps?.permissionStatus === 'denied' ? 'denied' : 'unavailable',
      mockRiskDetected: false,
      distanceMeters: null,
      errorCode: '',
      reasons: [],
      securityAdvisory,
    };
  }

  if (!hasCoords) {
    const isDenied = gps?.permissionStatus === 'denied';
    return {
      passed: false,
      gpsStatus: isDenied ? 'denied' : 'unavailable',
      mockRiskDetected: false,
      distanceMeters: null,
      errorCode: isDenied ? 'GPS_PERMISSION_DENIED' : 'GPS_LOCATION_REQUIRED',
      reasons: [
        isDenied
          ? 'Location permission was denied, and GPS verification is required by this application.'
          : 'Application policy requires verified device GPS coordinates.',
      ],
      securityAdvisory,
    };
  }

  const lat = gps!.latitude!;
  const lng = gps!.longitude!;

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return {
      passed: false,
      gpsStatus: 'unavailable',
      mockRiskDetected: true,
      distanceMeters: null,
      errorCode: 'GPS_INVALID_COORDINATES',
      reasons: ['Latitude/longitude coordinates are outside valid WGS84 bounds.'],
      securityAdvisory,
    };
  }

  const reasons: string[] = [];
  let errorCode = '';
  let mockRiskDetected = Boolean(gps!.isMockProvider);

  if (gps!.isMockProvider) {
    errorCode = 'GPS_MOCK_LOCATION_DETECTED';
    reasons.push('OS reported mock location provider enabled on device.');
  }

  // Zero-decimal coordinates or (0,0) null-island anomaly check
  if (
    (lat === 0 && lng === 0) ||
    (Number.isInteger(lat) && Number.isInteger(lng))
  ) {
    mockRiskDetected = true;
    errorCode = errorCode || 'GPS_SPOOF_ANOMALY';
    reasons.push('Suspicious synthetic coordinate precision detected.');
  }

  const maxAccuracy = config.accuracyThresholdM && config.accuracyThresholdM > 0
    ? config.accuracyThresholdM
    : 300;
  if (gps!.accuracyMeters !== undefined && gps!.accuracyMeters > maxAccuracy) {
    errorCode = errorCode || 'GPS_LOW_ACCURACY';
    reasons.push(
      `Location accuracy (${Math.round(gps!.accuracyMeters)}m) exceeds ${maxAccuracy}m threshold.`
    );
  }

  if (gps!.timestampMs !== undefined && Math.abs(Date.now() - gps!.timestampMs) > 120_000) {
    errorCode = errorCode || 'GPS_STALE_TIMESTAMP';
    reasons.push('Location fix timestamp is older than 120 seconds.');
  }

  let distanceMeters: number | null = null;
  if (config.geofenceLat !== null && config.geofenceLng !== null) {
    distanceMeters = Math.round(
      haversineDistanceMeters(lat, lng, config.geofenceLat, config.geofenceLng)
    );
    if (distanceMeters > config.geofenceRadiusM) {
      errorCode = errorCode || 'GPS_OUTSIDE_GEOFENCE';
      reasons.push(
        `Device is ${distanceMeters}m from allowed geofence center (limit ${config.geofenceRadiusM}m).`
      );
    }
  }

  return {
    passed: reasons.length === 0,
    gpsStatus: 'captured',
    mockRiskDetected,
    distanceMeters,
    errorCode: reasons.length === 0 ? '' : errorCode,
    reasons,
    securityAdvisory,
  };
}
