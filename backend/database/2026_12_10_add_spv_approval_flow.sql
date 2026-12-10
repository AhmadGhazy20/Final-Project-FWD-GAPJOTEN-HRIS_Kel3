-- Patch untuk database yang sudah ada (db_uas).
-- Jalankan sekali sebelum memakai alur persetujuan dua tingkat (SPV -> HRD).
-- Jika database dibuat ulang dari gapjoten_hris_database.sql, patch ini tidak perlu dijalankan.

ALTER TABLE leave_requests
  MODIFY status ENUM('pending', 'spv_approved', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
  ADD COLUMN spv_decided_by INT UNSIGNED NULL AFTER status,
  ADD COLUMN spv_decision_notes VARCHAR(500) NULL AFTER spv_decided_by,
  ADD COLUMN spv_decided_at DATETIME NULL AFTER spv_decision_notes,
  ADD KEY idx_leave_requests_spv_decided_by (spv_decided_by),
  ADD CONSTRAINT fk_leave_requests_spv_decided_by
    FOREIGN KEY (spv_decided_by) REFERENCES users (id) ON DELETE SET NULL;

-- Pengajuan lama yang masih 'pending' otomatis menjadi antrean persetujuan SPV.
-- Pengajuan lama yang sudah 'approved' / 'rejected' tetap dianggap final.
