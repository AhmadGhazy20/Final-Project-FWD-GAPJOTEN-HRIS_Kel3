import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const officePinIcon = L.divIcon({
  className: 'geofence-office-pin',
  html: `
    <div style="
      width: 28px; height: 28px;
      display: flex; align-items: center; justify-content: center;
      filter: drop-shadow(0 2px 4px rgba(15,23,42,0.35));
    ">
      <svg viewBox="0 0 24 24" width="28" height="28" fill="#dc2626" stroke="#ffffff" stroke-width="1.6">
        <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z"/>
      </svg>
    </div>
  `,
  iconSize: [28, 28],
  iconAnchor: [14, 27],
  popupAnchor: [0, -24],
});

const userDotIcon = L.divIcon({
  className: 'geofence-user-dot',
  html: `
    <div style="
      width: 16px; height: 16px; border-radius: 50%;
      background: #2563eb; border: 3px solid #ffffff;
      box-shadow: 0 0 0 4px rgba(37,99,235,0.28);
    "></div>
  `,
  iconSize: [16, 16],
  iconAnchor: [8, 8],
});

const OfficeGeofenceMap = ({
  officeLat,
  officeLng,
  radiusMeters = 100,
  officeLabel = 'Lokasi Kantor',
  userPosition = null,
  height = 240,
}) => {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerGroupRef = useRef(null);

  const validOffice = Number.isFinite(Number(officeLat)) && Number.isFinite(Number(officeLng));
  const lat = validOffice ? Number(officeLat) : -6.4115367;
  const lng = validOffice ? Number(officeLng) : 106.8748398;
  const radius = Math.max(10, Number(radiusMeters) || 100);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [lat, lng],
      zoom: 17,
      scrollWheelZoom: false,
      attributionControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
    }).addTo(map);

    mapRef.current = map;
    layerGroupRef.current = L.layerGroup().addTo(map);

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    const circle = L.circle([lat, lng], {
      radius,
      color: '#16a34a',
      weight: 2.5,
      fillColor: '#22c55e',
      fillOpacity: 0.22,
    }).addTo(group);

    L.marker([lat, lng], { icon: officePinIcon })
      .bindPopup(`<strong>${officeLabel}</strong><br/>Zona radius ${radius} meter`)
      .addTo(group);

    const hasUser = userPosition
      && Number.isFinite(Number(userPosition.latitude))
      && Number.isFinite(Number(userPosition.longitude));

    if (hasUser) {
      const uLat = Number(userPosition.latitude);
      const uLng = Number(userPosition.longitude);
      L.marker([uLat, uLng], { icon: userDotIcon })
        .bindPopup('<strong>Posisi GPS Anda</strong>')
        .addTo(group);

      const bounds = circle.getBounds().extend([uLat, uLng]);
      map.fitBounds(bounds, { padding: [28, 28], maxZoom: 17 });
    } else {
      map.fitBounds(circle.getBounds(), { padding: [24, 24], maxZoom: 17 });
    }
  }, [lat, lng, radius, officeLabel, userPosition?.latitude, userPosition?.longitude]);

  return (
    <div style={{ marginTop: '0.75rem', marginBottom: '0.75rem' }}>
      <div
        ref={containerRef}
        style={{
          width: '100%',
          height: `${height}px`,
          borderRadius: '10px',
          overflow: 'hidden',
          border: '1px solid #cbd5e1',
          zIndex: 1,
        }}
      />
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '0.85rem',
          marginTop: '0.45rem',
          fontSize: '0.78rem',
          color: '#475569',
          alignItems: 'center',
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
          <span style={{ width: 10, height: 10, borderRadius: '50%', background: '#dc2626', display: 'inline-block' }} />
          Titik Kantor
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
          <span style={{ width: 12, height: 12, borderRadius: '50%', background: 'rgba(34,197,94,0.28)', border: '2px solid #16a34a', display: 'inline-block' }} />
          Zona Radius {radius} m
        </span>
        {userPosition && (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
            <span style={{ width: 10, height: 10, borderRadius: '50%', background: '#2563eb', display: 'inline-block' }} />
            Posisi GPS Anda
          </span>
        )}
      </div>
    </div>
  );
};

export default OfficeGeofenceMap;
