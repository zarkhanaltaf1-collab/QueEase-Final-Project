import { useEffect, useRef } from 'react';
import L from 'leaflet';

export default function BookingMap({ salonLat, salonLng, salonName, customerLat, customerLng, customerName, showCustomer }) {
  const mapElRef = useRef(null);
  const mapRef = useRef(null);
  const layerGroupRef = useRef(null);

  useEffect(() => {
    if (!mapElRef.current || mapRef.current) return;

    const map = L.map(mapElRef.current, {
      center: [salonLat || 31.5122, salonLng || 74.3514],
      zoom: 14,
      scrollWheelZoom: false
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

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
    const bounds = [];

    if (salonLat && salonLng) {
      const salonMarker = L.circleMarker([salonLat, salonLng], {
        radius: 9,
        color: '#6b0f1a',
        fillColor: '#6b0f1a',
        fillOpacity: 0.9,
        weight: 2
      }).bindPopup(`<strong>${salonName || 'Salon'}</strong><br/>Destination`);
      salonMarker.addTo(group);
      bounds.push([salonLat, salonLng]);
    }

    if (showCustomer && customerLat && customerLng) {
      const custMarker = L.circleMarker([customerLat, customerLng], {
        radius: 8,
        color: '#111111',
        fillColor: '#ffffff',
        fillOpacity: 1,
        weight: 3
      }).bindPopup(`<strong>${customerName || 'Customer'}</strong><br/>Live Location`);
      custMarker.addTo(group);
      bounds.push([customerLat, customerLng]);

      if (salonLat && salonLng) {
        L.polyline(
          [
            [customerLat, customerLng],
            [salonLat, salonLng]
          ],
          { color: '#6b0f1a', weight: 2.5, dashArray: '6, 6' }
        ).addTo(group);
      }
    }

    if (bounds.length === 2) {
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 16 });
    } else if (bounds.length === 1) {
      map.setView(bounds[0], 15);
    }
  }, [salonLat, salonLng, salonName, customerLat, customerLng, customerName, showCustomer]);

  const googleMapsUrl =
    showCustomer && customerLat && customerLng
      ? `https://www.google.com/maps/dir/?api=1&origin=${customerLat},${customerLng}&destination=${salonLat},${salonLng}&travelmode=driving`
      : `https://www.google.com/maps/search/?api=1&query=${salonLat},${salonLng}`;

  return (
    <div>
      <div ref={mapElRef} className="map-frame" />
      <div className="meta-line" style={{ marginTop: '0.5rem', justifyContent: 'space-between', alignItems: 'center' }}>
        <span className="small-desc">
          Maroon pin: Salon &middot; Black ring: Customer live position
        </span>
        <a
          href={googleMapsUrl}
          target="_blank"
          rel="noreferrer"
          className="btn btn-outline btn-sm"
        >
          Open Google Maps Directions
        </a>
      </div>
    </div>
  );
}
