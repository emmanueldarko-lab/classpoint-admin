import { prisma } from "./db.js";
import { DEFAULT_GPS_ACCURACY_THRESHOLD_M } from "../shared/constants.js";
import { ApiError } from "./responses.js";

const EARTH_RADIUS_M = 6_371_000;

export function haversineMetres(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
) {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(a));
}

export async function getGpsAccuracyThreshold() {
  const setting = await prisma.systemSetting.findUnique({
    where: { key: "gps_accuracy_threshold_m" },
  });
  const value = setting ? Number(setting.value) : DEFAULT_GPS_ACCURACY_THRESHOLD_M;
  return Number.isFinite(value) && value > 0 ? value : DEFAULT_GPS_ACCURACY_THRESHOLD_M;
}

/**
 * A GPS fix reported with accuracy `a` means the true position is within ~`a`
 * metres of the reported coordinate. Adding the reported accuracy to the
 * geofence radius avoids false rejections on coarse consumer GPS while still
 * using the strict radius for high-accuracy readings.
 *
 * Controlled by the `geofence_accuracy_tolerance` setting ("1"/"0", default on).
 */
export async function getEffectiveGeofenceRadius(baseRadius: number, accuracy: number) {
  const setting = await prisma.systemSetting.findUnique({
    where: { key: "geofence_accuracy_tolerance" },
  });
  const enabled = setting ? setting.value !== "0" : true;
  return enabled ? baseRadius + Math.max(0, accuracy) : baseRadius;
}

export function assertCoordinatePair(latitude: number, longitude: number) {
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
    throw new ApiError(400, "Latitude must be between -90 and 90.", "INVALID_LATITUDE");
  }
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    throw new ApiError(400, "Longitude must be between -180 and 180.", "INVALID_LONGITUDE");
  }
}

export function assertAccuracy(accuracy: number, threshold: number) {
  if (!Number.isFinite(accuracy) || accuracy < 0) {
    throw new ApiError(400, "GPS accuracy must be a positive number.", "INVALID_ACCURACY");
  }
  if (accuracy > threshold) return false;
  return true;
}
