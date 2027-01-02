import {
  BadGatewayException, BadRequestException, Injectable, ServiceUnavailableException
} from '@nestjs/common';
import { ComputeRouteDto, MapsTravelMode } from './maps.dto.js';

const ROUTES_ENDPOINT = 'https://routes.googleapis.com/directions/v2:computeRoutes';
const FIELD_MASK = 'routes.distanceMeters,routes.duration,routes.staticDuration,routes.polyline.encodedPolyline';
const ALLOWED_MODES = new Set<string>(Object.values(MapsTravelMode));

type ProviderRoute = {
  distanceMeters?: unknown;
  duration?: unknown;
  staticDuration?: unknown;
  polyline?: { encodedPolyline?: unknown };
};

function parseDuration(value: unknown): number | null {
  if (typeof value !== 'string' || value.length > 40) return null;
  const match = /^(\d+(?:\.\d+)?)s$/.exec(value);
  if (!match) return null;
  const seconds = Number(match[1]);
  return Number.isFinite(seconds) && seconds >= 0 && seconds <= 60 * 60 * 24 * 30
    ? Math.round(seconds) : null;
}

@Injectable()
export class GoogleMapsRoutesService {
  private readonly apiKey: string;

  constructor(private readonly fetchImpl: typeof fetch = globalThis.fetch) {
    this.apiKey = String(process.env.GOOGLE_MAPS_API_KEY ?? '').trim();
  }

  capabilities() {
    const configured = Boolean(this.apiKey);
    return {
      configured,
      provider: configured ? 'GOOGLE_MAPS_ROUTES' : 'UNCONFIGURED',
      routeCalculation: configured,
      supportedTravelModes: [...ALLOWED_MODES],
      requiresPerRequestLocationConsent: true,
      storesPreciseCoordinates: false,
      liveGps: false,
      mapRendering: false,
      navigation: false,
      attributionRequired: true
    };
  }

  async computeRoute(input: ComputeRouteDto) {
    if (input.consentToShareLocationWithGoogle !== true) {
      throw new BadRequestException('Explicit consent to share these location coordinates with Google Maps is required.');
    }
    if (!ALLOWED_MODES.has(input.travelMode)) {
      throw new BadRequestException('Unsupported route travel mode.');
    }
    if (!this.apiKey) {
      throw new ServiceUnavailableException('Google Maps Routes is not configured. Set a restricted server-side GOOGLE_MAPS_API_KEY after enabling billing and the Routes API.');
    }
    if (typeof this.fetchImpl !== 'function') {
      throw new ServiceUnavailableException('Google Maps route transport is unavailable.');
    }

    let languageCode = 'en';
    if (input.languageCode) {
      try {
        languageCode = Intl.getCanonicalLocales(input.languageCode)[0];
      } catch {
        throw new BadRequestException('languageCode must be a valid BCP 47 language tag.');
      }
    }

    const routeModifiers = {
      ...(input.avoidTolls === true ? { avoidTolls: true } : {}),
      ...(input.avoidHighways === true ? { avoidHighways: true } : {}),
      ...(input.avoidFerries === true ? { avoidFerries: true } : {})
    };
    const requestBody = {
      origin: { location: { latLng: { latitude: input.originLat, longitude: input.originLng } } },
      destination: { location: { latLng: { latitude: input.destinationLat, longitude: input.destinationLng } } },
      travelMode: input.travelMode,
      languageCode,
      units: 'METRIC',
      computeAlternativeRoutes: input.computeAlternativeRoutes === true,
      ...(Object.keys(routeModifiers).length ? { routeModifiers } : {})
    };

    let response: Response;
    try {
      response = await this.fetchImpl(ROUTES_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': this.apiKey,
          'X-Goog-FieldMask': FIELD_MASK
        },
        body: JSON.stringify(requestBody),
        redirect: 'error',
        signal: AbortSignal.timeout(15000)
      });
    } catch {
      throw new ServiceUnavailableException('Google Maps Routes could not be reached. No route result was produced.');
    }

    if (response.status === 429) {
      throw new ServiceUnavailableException('Google Maps Routes quota is currently unavailable. Try again later.');
    }
    if (!response.ok) {
      throw new BadGatewayException('Google Maps Routes rejected the request. Check API enablement, billing, key restrictions and supported regional coverage.');
    }

    let payload: { routes?: ProviderRoute[] };
    try {
      payload = await response.json() as { routes?: ProviderRoute[] };
    } catch {
      throw new BadGatewayException('Google Maps Routes returned an invalid response.');
    }

    if (!Array.isArray(payload.routes) || payload.routes.length === 0) {
      throw new BadGatewayException('Google Maps Routes returned no route for the selected locations and travel mode.');
    }

    const routes = payload.routes.slice(0, 3).map((route, index) => {
      const distanceMeters = route.distanceMeters;
      const durationSeconds = parseDuration(route.duration);
      const staticDurationSeconds = parseDuration(route.staticDuration);
      const encodedPolyline = route.polyline?.encodedPolyline;
      if (!Number.isSafeInteger(distanceMeters) || Number(distanceMeters) < 0
        || durationSeconds === null || staticDurationSeconds === null
        || typeof encodedPolyline !== 'string' || encodedPolyline.length > 200000) {
        throw new BadGatewayException('Google Maps Routes returned an incomplete route result.');
      }
      return {
        index,
        distanceMeters: Number(distanceMeters),
        durationSeconds,
        staticDurationSeconds,
        encodedPolyline
      };
    });

    return {
      provider: 'GOOGLE_MAPS_ROUTES',
      travelMode: input.travelMode,
      languageCode,
      routes,
      calculatedAt: new Date().toISOString(),
      attribution: `Powered by Google, ©${new Date().getUTCFullYear()} Google`
    };
  }
}
