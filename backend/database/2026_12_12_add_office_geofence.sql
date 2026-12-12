-- Patch untuk database db_uas yang sudah ada.
-- Menambahkan konfigurasi geofence kantor dan metadata lokasi absensi.

ALTER TABLE attendances
  ADD COLUMN location_mode ENUM('inside_office', 'outside_office') NOT NULL DEFAULT 'inside_office' AFTER liveness_passed,
  ADD COLUMN latitude DECIMAL(10, 7) NULL AFTER location_mode,
  ADD COLUMN longitude DECIMAL(10, 7) NULL AFTER latitude,
  ADD COLUMN distance_meters INT UNSIGNED NULL AFTER longitude,
  ADD COLUMN outside_reason VARCHAR(500) NULL AFTER distance_meters,
  ADD COLUMN outside_duration VARCHAR(100) NULL AFTER outside_reason;

INSERT INTO system_settings (setting_key, setting_value, description, updated_by)
VALUES
  ('office_location', 'Jl. Sindangkarsa RT 05/10 No. 100, Kel. Sukamaju Baru, Kec. Tapos, Depok, Jawa Barat', 'Lokasi kantor operasional utama', NULL),
  ('office_latitude', '-6.4115367', 'Latitude titik kantor untuk geofencing', NULL),
  ('office_longitude', '106.8748398', 'Longitude titik kantor untuk geofencing', NULL),
  ('office_radius_meters', '100', 'Radius geofence kantor dalam meter', NULL)
ON DUPLICATE KEY UPDATE
  setting_value = VALUES(setting_value),
  description = VALUES(description),
  updated_at = CURRENT_TIMESTAMP;
