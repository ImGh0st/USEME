import test from 'node:test';
import assert from 'node:assert/strict';
import { BadGatewayException, BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { GoogleMapsRoutesService } from '../dist/maps/google-maps-routes.service.js';

const routeInput = {
  originLat: 16.5062,
  originLng: 80.648,
  destinationLat: 16.5200,
  destinationLng: 80.6300,
  travelMode: 'DRIVE',
  consentToShareLocationWithGoogle: true
};

test('Google Maps route capability remains disabled without a server key', () => {
  const previous = process.env.GOOGLE_MAPS_API_KEY;
  delete process.env.GOOGLE_MAPS_API_KEY;
  try {
    const service = new GoogleMapsRoutesService(async () => { throw new Error('Must not call Google without a key.'); });
    const capabilities = service.capabilities();
    assert.equal(capabilities.configured, false);
    assert.equal(capabilities.routeCalculation, false);
    assert.equal(capabilities.liveGps, false);
    assert.equal(capabilities.mapRendering, false);
    assert.equal(capabilities.storesPreciseCoordinates, false);
  } finally {
    if (previous === undefined) delete process.env.GOOGLE_MAPS_API_KEY;
    else process.env.GOOGLE_MAPS_API_KEY = previous;
  }
});

test('route calculation fails closed without per-request location sharing consent', async () => {
  const previous = process.env.GOOGLE_MAPS_API_KEY;
  process.env.GOOGLE_MAPS_API_KEY = 'restricted-test-key';
  try {
    const service = new GoogleMapsRoutesService(async () => { throw new Error('Must not call Google without consent.'); });
    await assert.rejects(
      service.computeRoute({ ...routeInput, consentToShareLocationWithGoogle: false }),
      (error) => error instanceof BadRequestException
    );
  } finally {
    if (previous === undefined) delete process.env.GOOGLE_MAPS_API_KEY;
    else process.env.GOOGLE_MAPS_API_KEY = previous;
  }
});

test('route calculation refuses to make an external request when the API key is absent', async () => {
  const previous = process.env.GOOGLE_MAPS_API_KEY;
  delete process.env.GOOGLE_MAPS_API_KEY;
  try {
    let called = false;
    const service = new GoogleMapsRoutesService(async () => { called = true; return new Response('{}'); });
    await assert.rejects(
      service.computeRoute(routeInput),
      (error) => error instanceof ServiceUnavailableException
    );
    assert.equal(called, false);
  } finally {
    if (previous === undefined) delete process.env.GOOGLE_MAPS_API_KEY;
    else process.env.GOOGLE_MAPS_API_KEY = previous;
  }
});

test('route calculation requests a bounded field mask and returns sanitized route data', async () => {
  const previous = process.env.GOOGLE_MAPS_API_KEY;
  process.env.GOOGLE_MAPS_API_KEY = 'restricted-test-key';
  let requestSeen;
  try {
    const service = new GoogleMapsRoutesService(async (url, options) => {
      requestSeen = { url, options };
      return new Response(JSON.stringify({
        routes: [
          {
            distanceMeters: 5200,
            duration: '420s',
            staticDuration: '380s',
            polyline: { encodedPolyline: 'encoded-route-one' }
          },
          {
            distanceMeters: 6100,
            duration: '480s',
            staticDuration: '450s',
            polyline: { encodedPolyline: 'encoded-route-two' }
          }
        ]
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });

    const result = await service.computeRoute({
      ...routeInput,
      avoidTolls: true,
      avoidHighways: true,
      computeAlternativeRoutes: true,
      languageCode: 'en-IN'
    });

    assert.equal(requestSeen.url, 'https://routes.googleapis.com/directions/v2:computeRoutes');
    assert.equal(requestSeen.options.method, 'POST');
    assert.equal(requestSeen.options.redirect, 'error');
    assert.equal(requestSeen.options.headers['X-Goog-Api-Key'], 'restricted-test-key');
    assert.equal(requestSeen.options.headers['X-Goog-FieldMask'], 'routes.distanceMeters,routes.duration,routes.staticDuration,routes.polyline.encodedPolyline');
    const body = JSON.parse(requestSeen.options.body);
    assert.equal(body.origin.location.latLng.latitude, routeInput.originLat);
    assert.equal(body.destination.location.latLng.longitude, routeInput.destinationLng);
    assert.equal(body.travelMode, 'DRIVE');
    assert.deepEqual(body.routeModifiers, { avoidTolls: true, avoidHighways: true });
    assert.equal(body.computeAlternativeRoutes, true);
    assert.equal(result.routes.length, 2);
    assert.equal(result.routes[0].durationSeconds, 420);
    assert.equal(result.routes[0].staticDurationSeconds, 380);
    assert.equal(result.attribution.startsWith('Powered by Google'), true);
  } finally {
    if (previous === undefined) delete process.env.GOOGLE_MAPS_API_KEY;
    else process.env.GOOGLE_MAPS_API_KEY = previous;
  }
});

test('route calculation rejects provider responses that omit required distance, duration or polyline fields', async () => {
  const previous = process.env.GOOGLE_MAPS_API_KEY;
  process.env.GOOGLE_MAPS_API_KEY = 'restricted-test-key';
  try {
    const service = new GoogleMapsRoutesService(async () => new Response(JSON.stringify({
      routes: [{ distanceMeters: 1000, duration: '60s', polyline: {} }]
    }), { status: 200 }));
    await assert.rejects(
      service.computeRoute(routeInput),
      (error) => error instanceof BadGatewayException
    );
  } finally {
    if (previous === undefined) delete process.env.GOOGLE_MAPS_API_KEY;
    else process.env.GOOGLE_MAPS_API_KEY = previous;
  }
});

test('route calculation does not expose provider response details when the provider rejects a request', async () => {
  const previous = process.env.GOOGLE_MAPS_API_KEY;
  process.env.GOOGLE_MAPS_API_KEY = 'restricted-test-key';
  try {
    const service = new GoogleMapsRoutesService(async () => new Response('sensitive provider error body', { status: 403 }));
    await assert.rejects(
      service.computeRoute(routeInput),
      (error) => error instanceof BadGatewayException && !String(error.message).includes('sensitive provider error body')
    );
  } finally {
    if (previous === undefined) delete process.env.GOOGLE_MAPS_API_KEY;
    else process.env.GOOGLE_MAPS_API_KEY = previous;
  }
});
