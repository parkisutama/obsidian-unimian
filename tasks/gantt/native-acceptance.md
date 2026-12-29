# Gantt native acceptance

The [packages 1 to 3 checklist](#packages-1-to-3-checklist) at the end has not been performed yet.
The dated records before it are historical.

Catatan ini memisahkan bukti runtime Obsidian dari hasil tes otomatis.

## Read path — desktop

Tanggal uji: 2026-09-19

Penguji: maintainer

Tema: light dan dark

| Area | Hasil | Catatan |
| --- | --- | --- |
| Start dan End | Lulus | Date dan Date & time tampil sebagai rentang. |
| Parent (phase) | Lulus | Hierarchy property Parent tampil dan dapat di-collapse. |
| Group by Bases | Lulus | Group native menjadi fase tingkat atas bersama hierarchy Parent. |
| Progress | Lulus dengan catatan | Nilai terbaca dan tooltip menunjukkan persentase, tetapi fill kurang terlihat pada sebagian warna. |
| Color by | Lulus | Warna kategori diterapkan pada bar; kontras progress bergantung pada warna. |
| Ctrl/Cmd + wheel | Lulus; perbaikan tersedia | Picker sekarang terlihat, tersinkron, dan memakai nama resolusi Hours/Days/Weeks/Months/Quarters; perlu konfirmasi native build terbaru. |
| Today marker | Gagal; perbaikan tersedia | Marker UTC kini digeser ke wall-clock lokal sesuai offset runtime; perlu konfirmasi native build terbaru. |
| Tooltip | Perlu perbaikan | Tooltip library dan tooltip lain dapat bertumpuk saat hover. |
| Detail panel | Implementasi tersedia; perlu uji ulang terarah | Renderer Wise View menyediakan Start, End, Duration, Progress, dependency, dan properti Base. Temuan mixed precision pada End sudah diperbaiki dan perlu konfirmasi native. |
| Move/resize/dependency drawing | Belum diuji | View masih sengaja dipaksa read-only sampai GBETA-009–GBETA-011 selesai. |

## Follow-up yang diterima

- Toolbar harus menampilkan scale aktif dan picker harus ikut berubah setelah zoom dengan
  Ctrl/Cmd + wheel.
- Progress fill harus tetap terbaca pada warna kategori terang maupun gelap.
- Hover tidak boleh menampilkan dua tooltip yang saling menumpuk.
- Dependency harus memakai satu properti Depends on dan garis chart; pengguna tidak perlu
  menghafal atau menulis FS/SS/FF/SF.

## Write path

Tanggal uji: 2026-09-20

Build yang diuji: `eb907d9` (`008b09d` untuk core cascade)

Status preflight otomatis:

- `main.js`, `manifest.json`, dan `styles.css` berhasil dibangun dan diverifikasi.
- Gate repository lulus: 41 file tes / 417 tes, typecheck, Biome, dan ESLint.
- Bukti di bawah tetap harus berasal dari Obsidian desktop. Host Codex saat persiapan tidak
  menyediakan akses aplikasi native, sehingga hasil manual sengaja tidak diasumsikan.

### Fixture minimum

Gunakan tiga note biasa dan dua phase note. Nama properti boleh berbeda; petakan melalui
Configure view.

```yaml
# Phase A.md
start: 2026-10-01
end: 2026-10-06

# Phase B.md
start: 2026-10-07
end: 2026-10-12

# Task A.md
start: 2026-10-01
end: 2026-10-02
parent: "[[Phase A]]"
order: 10
progress: 25
depends_on: []

# Task B.md
start: 2026-10-04
end: 2026-10-05
parent: "[[Phase A]]"
order: 20
progress: 0
depends_on: []

# Task C.md
start: 2026-10-08
end: 2026-10-09
parent: "[[Phase B]]"
order: 10
progress: 0
depends_on: []
```

Konfigurasi awal: Start=`start`, End=`end`, Parent=`parent`, Order=`order`,
Progress=`progress`, Depends on=`depends_on`; Read only=off; seluruh izin editing=on;
When predecessor moves=`Do not shift automatically`; Write phase dates=off.

### Checklist §3.4

Catat `Lulus`, `Gagal`, atau `Terhalang` beserta nilai frontmatter aktual. Reload view setelah
setiap baris agar hasil sebelumnya tidak menyamarkan hasil berikutnya.

| Area | Langkah dan hasil yang diharapkan | Hasil | Catatan/bukti |
| --- | --- | --- | --- |
| Move | Geser Task A satu hari. Start dan End maju satu hari; durasi tetap. | Lulus dengan perbaikan UX lanjutan | Tambahan satu hari sudah hilang. Pada scale halus library sempat menampilkan boundary jam/UTC untuk properti Date; callback kini dikanonisasi kembali ke hari penuh dan tooltip Date tidak lagi menyebut UTC. |
| Resize | Tarik ujung kanan Task A satu hari. Hanya End bertambah satu hari. | Lulus dengan perbaikan UX lanjutan | Tambahan satu hari sudah hilang. Gesture Date kini dikanonisasi ke boundary hari penuh sebelum render/cascade. |
| Progress | Tarik progress Task A. `progress` menjadi integer yang terlihat pada chart. | Lulus | Nilai dapat dinaikkan dan diturunkan secara normal. |
| Summary drag | Geser bar Phase A. Task A dan B ikut bergeser; tanggal Phase A tidak ditulis karena Write phase dates=off. | Perlu uji ulang terarah | Task A dan B ikut bergeser dan tambahan satu hari sudah hilang. Temuan Hours: library dapat memberi phase batas sub-hari sementara sehingga validasi Date salah menolak batch. Phase kini di-roll-up ulang dari descendant setelah snapping; uji ulang satu phase pendek dan satu phase multi-hari. |
| Dependency create | Tarik dari endpoint akhir Task A ke endpoint awal Task B. Tepat satu `[[Task A]]` ditambahkan ke `depends_on` Task B dan satu garis tampil. | Lulus dengan regresi lanjutan | Link A→B berhasil dibuat. Setelah A digeser, link sempat hilang dari `depends_on` B; perbaikan kini membatasi perubahan dependency hanya pada gesture create/delete dan perlu uji ulang. |
| Dependency reject | Coba endpoint selain end-to-start. Gesture ditolak dan frontmatter tidak berubah. | Belum diuji | |
| Dependency delete | Pilih/hapus garis A→B. Hanya link Task A di `depends_on` Task B yang hilang. | Lulus | Link dapat dihapus. |
| Reparent | Pindahkan Task B dari Phase A ke Phase B. `parent` menjadi `[[Phase B]]`. Drop ke group sintetis harus ditolak. | Belum diuji | |
| Reorder | Tukar urutan Task A/B dalam phase. `order` sibling menjadi 10, 20; tanpa property Order gesture harus ditolak. | Lulus | Tanpa konfigurasi Order muncul Notice. Nilai 10, 20 memang sengaja diberi jarak agar penyisipan berikutnya dapat memakai nilai di antaranya tanpa selalu menomori ulang semua sibling. |
| Create | Gambar range di area create. Note baru dibuat melalui template dengan Start/End terisi; Parent memang belum diisi karena draft library tidak membawa row target. | Lulus dengan catatan | Gambar di area kosong terbawah membuat note `New note 2026-09-16`; penamaan/template khusus belum dikonfigurasi. |
| Detail edit | Ubah tanggal/progress/durasi dari panel detail. Jalur write sama seperti move/progress. | Perlu uji ulang terarah | Edit dasar lulus. Temuan baru: Start Date & time dengan End Date-only sempat membuat hasil Duration kehilangan jam saat ditulis. End kini dipromosikan ke Date & time ketika End atau Duration diedit; perlu konfirmasi bahwa jam tetap ada setelah panel dibuka ulang. |
| Echo state | Setelah write sukses, horizontal scroll, phase collapse, selection, dan detail panel tetap pada state sebelumnya. | Perlu uji ulang terarah | Cara uji belum jelas bagi penguji; gunakan langkah singkat di bawah tabel. |
| Failure revert | Dengan target property formula/tidak writable, write menampilkan Notice dan chart kembali ke nilai sebelumnya. | Dicakup tes otomatis | Tidak dipaksakan pada vault acceptance karena membutuhkan kegagalan write yang disengaja. Uji unit memverifikasi kegagalan hasil maupun exception mengembalikan baseline dan menampilkan Notice. |

Uji Echo state: scroll horizontal menjauh dari posisi awal, collapse satu phase, pilih task dan
buka detailnya, lalu ubah progress task tersebut. Setelah save, posisi scroll, kondisi collapse,
task terpilih, dan panel detail harus tetap sama.

GBETA-014 kini menyediakan detail panel custom: Date ditampilkan sebagai rentang hari inklusif
(tanpa boundary jam tersembunyi), sedangkan Date & time mempertahankan jam lokal-floating.
Duration dapat diedit dan menghitung End melalui jalur mutation yang sama. Jika Start sudah Date &
time tetapi End masih Date-only, edit End/Duration mempromosikan End ke Date & time karena durasi
sub-hari tidak dapat disimpan secara utuh sebagai Date-only.

Catatan snapping build terbaru: Date selalu bergerak per hari. Date & time hanya mengubah jam
pada resolusi Hours; Days/Weeks/Months/Quarters mempertahankan jam dan durasi sambil membulatkan
pergeseran ke unit kalender picker sebelum cascade dijalankan. Preview pointer masih berasal dari
library, sedangkan nilai final terlihat setelah pointer dilepas.

### Checklist dependency schedule dan phase dates

| Mode | Langkah dan hasil yang diharapkan | Hasil | Catatan/bukti |
| --- | --- | --- | --- |
| None | Dengan A→B, geser A melewati awal B. B tidak bergeser; garis memperlihatkan konflik. | Lulus | Do not shift automatically mempertahankan tanggal successor. |
| Overlap | Pilih Shift only when dates overlap lalu geser A melewati awal B. B maju minimum sampai start B = end A dan durasi B tetap. | Gagal, perbaikan tersedia | Successor bergeser terlalu jauh ketika callback Date membawa jam internal. Input kini dikanonisasi ke boundary hari sebelum cascade; perlu uji ulang build terbaru. |
| Maintain gap | Pilih Shift and maintain time lalu geser A dua hari. B dan successor berikutnya maju dua hari; seluruh durasi tetap. | Belum diuji | |
| Phase dates off | Geser descendant. Bar phase roll-up berubah, tetapi frontmatter phase tidak berubah. | Belum diuji | |
| Phase dates on | Aktifkan Write phase dates dan geser descendant. Start/End phase ditulis sesuai roll-up. Ulangi pada phase Date & time untuk memastikan jam tidak hilang. | Belum diuji | |

### Persetujuan maintainer

- [x] Seluruh kegagalan/penyimpangan di atas sudah dicatat.
- [x] Maintainer menyetujui Gate 2 dan GBETA-012 dapat ditutup (2026-09-20: “saat ini sudah bisa lanjut”).

## Persetujuan akhir (GBETA-017)

Tanggal: 2026-09-20

Keputusan maintainer: uji native dinyatakan cukup untuk melanjutkan. Maintainer melaporkan sebagian
besar alur sudah dicek di desktop dan tidak menemukan ketidaknyamanan atau ketidaksesuaian. Hasil per
alur tidak dirinci satu per satu di sini.

Belum diverifikasi dan sengaja ditunda oleh maintainer (bukan lulus):

| Area | Status | Risiko |
| --- | --- | --- |
| Mobile (sentuhan, tahan 400 ms untuk menggeser, toolbar) | Belum diuji | Perilaku di layar sentuh tidak diketahui |
| Popout window | Belum diuji | Library memakai `document` global; drag mungkin tidak jalan (lihat spec §5) |
| Navigasi dan edit lewat keyboard | Belum diuji | Aksesibilitas keyboard tidak terbukti |
| Konsol (warning atau error) | Belum diperiksa | Ada peringatan yang tidak terlihat |
| Arsiran hari libur dan snap ke hari kerja | Belum dikonfirmasi | Opsi kalender kerja belum terbukti |
| Warna progress di kedua tema setelah perbaikan kontras | Belum dilihat | Kontras terburuk terhitung 2.62, belum dilihat langsung |

Tidak ada bug kehilangan atau kerusakan data yang diketahui terbuka. Dua bug penyimpanan yang ditemukan
(zona waktu pada Date & time, dan kurung wikilink yang terus bertambah) sudah diperbaiki dan punya
test regresi.

## Follow-up native (2026-09-21 s.d. 2026-09-23)

- **Toolbar dan header timeline tidak sticky saat scroll** — diperbaiki. Penyebabnya `height: 100%`
  di elemen root tidak pernah resolve ke nilai pasti pada pembungkus Bases milik Obsidian (leluhurnya
  auto-sized mengikuti isi), sehingga seluruh pane ikut membesar dan scroll, membawa toolbar dan
  header ikut naik-turun. `BasesGanttView.onload()` kini menyalin `clientHeight` leluhur scroll asli
  ke `style.height` lewat `ResizeObserver`, teknik yang sama dengan `BasesTimelineView`. Dikonfirmasi
  maintainer: sudah sticky (commit `29fdfab`, `8497792`).
- **Ctrl/Cmd + wheel zoom "tidak berfungsi"** — bukan bug. Toggle **Zoom with Ctrl/Cmd + wheel** di
  pengaturan view defaultnya mati; setelah dinyalakan, zoom bekerja normal. Dikonfirmasi maintainer
  2026-09-23.
- Performa dirasakan maintainer sedikit membaik dibanding sebelumnya (konsisten dengan perbaikan
  scan kuadratik di GBETA-016).

Ditutup sementara oleh maintainer 2026-09-23: cukup untuk saat ini, lanjut nanti kalau ada temuan baru.

## Packages 1 to 3 checklist

Use a disposable test vault and invented notes only. Record the tested plugin code SHA and results beside each check when a person performs it.

### Test vault setup

Create a Base containing the notes named below. Use `date_start`, `date_end`, `depends_on`,
`depends_on_ss`, `depends_on_ff`, `depends_on_sf`, `category`, and `progress` as ordinary note
properties. Map the date and relation properties in Gantt. Use distinct properties for each
relation type. Turn off **Read only** and enable **Draw dependencies** and **Delete dependencies**.
Keep all test data in the disposable vault.

### Relation edits

#### Add each relation type

- [ ] **FS relation.** Setup: `Predecessor FS` and `Successor FS` have valid planned dates;
  `Successor FS` has no `depends_on` value. Action: draw from the predecessor finish to the
  successor start. Expected: the line appears after the note write and only `depends_on` changes.

  Before:

  ```yaml
  date_start: 2026-03-05
  date_end: 2026-03-06
  ```

  After:

  ```yaml
  date_start: 2026-03-05
  date_end: 2026-03-06
  depends_on:
    - "[[Predecessor FS]]"
  ```

- [ ] **SS relation.** Setup: `Predecessor SS` and `Successor SS` have valid planned dates;
  `Successor SS` has no `depends_on_ss` value. Action: draw from start to start. Expected: only
  `depends_on_ss` is added after the note write.

  Before:

  ```yaml
  date_start: 2026-03-05
  date_end: 2026-03-06
  ```

  After:

  ```yaml
  date_start: 2026-03-05
  date_end: 2026-03-06
  depends_on_ss:
    - "[[Predecessor SS]]"
  ```

- [ ] **FF relation.** Setup: `Predecessor FF` and `Successor FF` have valid planned dates;
  `Successor FF` has no `depends_on_ff` value. Action: draw from finish to finish. Expected: only
  `depends_on_ff` is added after the note write.

  Before:

  ```yaml
  date_start: 2026-03-05
  date_end: 2026-03-06
  ```

  After:

  ```yaml
  date_start: 2026-03-05
  date_end: 2026-03-06
  depends_on_ff:
    - "[[Predecessor FF]]"
  ```

- [ ] **SF relation.** Setup: `Predecessor SF` and `Successor SF` have valid planned dates;
  `Successor SF` has no `depends_on_sf` value. Action: draw from start to finish. Expected: only
  `depends_on_sf` is added after the note write.

  Before:

  ```yaml
  date_start: 2026-03-05
  date_end: 2026-03-06
  ```

  After:

  ```yaml
  date_start: 2026-03-05
  date_end: 2026-03-06
  depends_on_sf:
    - "[[Predecessor SF]]"
  ```

- [ ] **Menu and type eligibility.** Setup: map two or more distinct relation properties. Action:
  draw a line whose endpoints imply one mapped type, then draw one implying an unavailable type.
  Expected: the small menu opens for the mapped choices, preselects the implied writable type, and
  disables any unmapped, non-note or shared-property type with an explanation. A one-type mapping
  saves without a menu.

- [ ] **No date side effects.** Setup: use a successor with planned dates and a relation property.
  Action: add and then remove a relation. Expected: each relation operation changes only that
  relation property; Start and End remain unchanged, including for FS.

- [ ] **Remove from an arrow.** Setup: put one relation on a pair and then two different relation
  types on another pair. Action: remove each arrow. Expected: one relation is removed directly;
  the pair with two relations opens a menu with only the existing types and no preselection.

- [ ] **Keep a sibling relation.** Setup: `Successor Remove` depends on
  `Predecessor Remove` by both FS and FF. Action: remove the FF relation from the inspector.
  Expected: only the FF property changes; the FS link remains.

  Before:

  ```yaml
  depends_on:
    - "[[Predecessor Remove]]"
  depends_on_ff:
    - "[[Predecessor Remove]]"
  ```

  After:

  ```yaml
  depends_on:
    - "[[Predecessor Remove]]"
  depends_on_ff: []
  ```

- [ ] **Remove from the inspector.** Setup: put FS and FF relations on `Successor Inspector`, and
  filter `Predecessor Hidden` out of the Base. Action: remove the listed FF relation in the
  inspector. Expected: exactly FF is removed and FS remains.

- [ ] **Refused second line.** Setup: add one relation between `Predecessor Pair` and
  `Successor Pair`. Action: try to draw a second type between the same pair. Expected: the chart
  refuses the second line. Add the second type through the successor's note properties and
  refresh; both types are then shown.

### Confirmed shifts

#### Date values

- [ ] **Two-step shift.** Setup: map Date properties. `Predecessor Date` has
  `date_start: 2026-03-02` and `date_end: 2026-03-04`. `Successor Date` has
  `date_start: 2026-03-05`, `date_end: 2026-03-07`, and depends on `Predecessor Date` by FS.
  Set **When predecessor moves** to **Shift and maintain time between tasks**. Action: move both
  predecessor endpoints two days later, review the impact, choose Continue, then confirm. Expected:
  both notes' planned dates move by two days. No baseline, actual, forecast, progress or relation
  property changes.

  Before:

  ```yaml
  # Predecessor Date
  date_start: 2026-03-02
  date_end: 2026-03-04
  ```

  ```yaml
  # Successor Date
  date_start: 2026-03-05
  date_end: 2026-03-07
  depends_on:
    - "[[Predecessor Date]]"
  ```

  After:

  ```yaml
  # Predecessor Date
  date_start: 2026-03-04
  date_end: 2026-03-06
  ```

  ```yaml
  # Successor Date
  date_start: 2026-03-07
  date_end: 2026-03-09
  depends_on:
    - "[[Predecessor Date]]"
  ```

- [ ] **Move only.** Setup: use the Date pair above with **When predecessor moves** enabled.
  Action: move the predecessor, then choose **Move only** in the first confirmation step.
  Expected: only the directly edited note's planned dates are written; the successor stays put and
  the resulting conflict is displayed.

#### Date & time values

- [ ] **Timed shift and precision.** Setup: map Date & time properties.
  `Predecessor Timed` has `date_start: 2026-03-02T09:00` and `date_end: 2026-03-02T17:00`.
  `Successor Timed` has `date_start: 2026-03-02T18:00`, `date_end: 2026-03-02T21:00`, and an FS
  relation to `Predecessor Timed`. Set the scale to Day and enable maintain time. Action: move
  both predecessor endpoints forward two hours and confirm in both steps. Expected: both notes
  move two hours, minutes are retained, and no Date-only conversion, offset, or unrelated property
  is written.

  Before:

  ```yaml
  # Predecessor Timed
  date_start: 2026-03-02T09:00
  date_end: 2026-03-02T17:00
  ```

  ```yaml
  # Successor Timed
  date_start: 2026-03-02T18:00
  date_end: 2026-03-02T21:00
  depends_on:
    - "[[Predecessor Timed]]"
  ```

  After:

  ```yaml
  # Predecessor Timed
  date_start: 2026-03-02T11:00
  date_end: 2026-03-02T19:00
  ```

  ```yaml
  # Successor Timed
  date_start: 2026-03-02T20:00
  date_end: 2026-03-02T23:00
  depends_on:
    - "[[Predecessor Timed]]"
  ```

### Shift safety and interaction

- [ ] **Cancel paths.** Setup: use a predecessor and successor that would shift. Action: test
  Cancel, Escape, closing the dialog, and closing the view before confirmation. Expected: no note
  changes, including no write to the direct edit.
- [ ] **Outside edit.** Setup: prepare a shift preview, then change a planned date or dependency
  property directly in the note before confirming. Action: continue the confirmation. Expected:
  the operation is cancelled, no chart write occurs, and the view reloads from the note.
- [ ] **Failure order.** Setup: prepare a three-note cascade and make the second note's write fail.
  Action: confirm the shift. Expected: the first note remains changed, later writes stop, no
  rollback is attempted, and the user is told which note changed and which did not.
- [ ] **No downstream effect.** Setup: move a task with no affected successor. Action: move it
  with either shift policy. Expected: the direct edit saves without a confirmation dialog.
- [ ] **All link policies and boundaries.** Setup: prepare FS, SS, FF and SF chains, a diamond, a
  cycle, a negative predecessor move, a finish resize, mixed Date/Date & time precision, and
  blocked successors (no stored start, missing stored finish, calculated dates, phase, cycle,
  finished work and deadline). Action: exercise **Shift only when dates overlap** and
  **Shift and maintain time between tasks** for each applicable setup. Expected: duration is
  preserved, each eligible task shifts at most once, cycles and blocked tasks do not propagate,
  and blocked reasons appear in the preview. Do not expect an automatic shift through hidden
  notes.
- [ ] **Policy inactive.** Setup: make the view read-only, turn **Move bars** off, or map a needed
  Start or End to a formula. Action: configure an automatic shift policy and attempt a move.
  Expected: no downstream shift is applied.

### Schedule health and critical path

- [ ] **Actual and forecast edits.** Setup: enable schedule tracking and **Edit actual and forecast
  dates**, and leave **Status date** empty. Action: set Actual start, Actual end and Forecast end in
  the inspector. Expected: each edit changes only its own property.
- [ ] **Actual bar.** Setup: a finished task with a short actual range. Action: drag and resize its
  gray bar. Expected: only Actual start and Actual end change, and the full caption stays beside the bar.
- [ ] **Milestones.** Setup: one milestone with and one without a stored start. Action: view them in
  every scale and scroll horizontally. Expected: the diamond sits on the finish date, and no start
  date is ever added.
- [ ] **Conflicts.** Setup: one violated link of each type. Action: open each successor's inspector.
  Expected: each row names the type and how far it is violated.
- [ ] **Critical path.** Setup: a chain that ends before a linked deadline. Action: turn **Show
  critical path** on and off. Expected: critical bars gain a thick outline and the word Critical, the
  inspector shows float and reserve, and no note changes.

### Native UI checks

- [ ] **Keyboard only.** Setup: use a view with multiple mapped relation types and a shift preview.
  Action: complete link menus and both confirmation steps using only the keyboard. Expected:
  focus stays within each dialog, Escape cancels without writes, and Enter cannot approve a shift
  by skipping the review step.
- [ ] **Popout.** Setup: open the Base in an Obsidian popout. Action: inspect and use relation
  editing and shift confirmation. Expected: dialogs are positioned in the correct window; record
  any chart-library drag limitation without claiming it passed.
- [ ] **Narrow pane.** Setup: resize the Base to a narrow pane. Action: open relation choices,
  inspector relations and a multi-note shift preview. Expected: controls remain readable,
  reachable and unclipped.
- [ ] **Light and dark themes.** Setup: use each default theme with a red category and a green
  category. Action: inspect relation lines, relation menus, shift previews and health markers.
  Expected: text has at least 4.5:1 contrast and non-text markers at least 3:1 against adjacent
  colors.
- [ ] **Touch.** Setup: use a touch device with the same dummy Base. Action: draw or remove a
  relation and move a bar with a shift preview. Expected: gestures and confirmation controls are
  usable and no unintended note changes occur.
- [ ] **Scale and scrolling.** Setup: use a sufficiently wide schedule with all configured scales.
  Action: switch every scale and scroll horizontally, including after opening and closing the
  inspector. Expected: lines stay attached to the correct bars and dates do not change.
- [ ] **YAML review.** Setup: save a copy of each note's YAML before every edit. Action: compare
  the note after relation changes, direct moves, confirmed shifts and cancellations. Expected:
  only the properties allowed by each action changed; relation changes never move dates, and
  shifts never change baseline, actual, forecast, progress or relation properties.

### Results

Nothing has been checked in a real Obsidian app yet. This section is reserved for a person
performing the checks and recording the plugin code SHA, Obsidian version, device, and outcome.
