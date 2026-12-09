# 09 — Plan de Rework `/admin` (Experiență 1:1 WordPress Classic + Extra-opțiuni Honterus)

Specificație de arhitectură și design UI/UX pentru transformarea panoului `/admin` într-o interfață familiară **1:1 cu WordPress (`wp-admin` + Classic Editor)**, păstrând integral backend-ul existent pe **Cloudflare Workers + D1 + R2**.

> **Status:** Planificat / Aprobat ca direcție (de implementat când ajungem la faza `/admin`).

---

## 1. Context & Decizia Arhitecturală (De ce Varianta A)

Conform auditului vechiului site ([docs/01_LEGACY_CONTENT_AND_MIGRATION_MAP.md](01_LEGACY_CONTENT_AND_MIGRATION_MAP.md)), personalul școlii folosea WordPress (`/lic/wp-admin/`) pentru a edita pagini, a încărca PDF-uri/DOCX-uri/imagini în Media Library și a le insera ca linkuri sau tabele.

### Opțiuni evaluate & de ce s-a ales Varianta A:
- **Varianta A (Aleasă): UI `wp-admin` Classic 1:1 + Editor vizual TipTap (ProseMirror) peste backend-ul custom D1/R2:**
  1. **Familiaritate 1:1 și risc zero pentru personal netehnic:** Bară clasică de formatare tip Microsoft Word / WordPress Classic + **Copy-Paste curat direct din Word / Google Docs / Excel**, fără opțiuni de layout complexe care pot strica paginile pe mobil.
  2. **Suport nativ pentru 3 limbi (`RO · DE · EN`) pe aceeași pagină:** Funcționează natural pe tab-urile lingvistice existente din `EntityForm.astro`.
  3. **Ultra-ușor (~45 KB JS doar pe `/admin`, zero React):** Nu adaugă ~1,5–2 MB de pachete `@wordpress/*` și nu cere găzduire PHP/MySQL separată.
  4. **Zero modificări destructive în baza D1:** Editorul vizual sincronizează automat conținutul în câmpurile Markdown existente (`bodyMdRo` / `bodyMdDe` / `bodyMdEn`), astfel încât `src/server/admin/crud.ts` și `src/server/markdown.ts` (`renderMarkdown()`) rămân compatibile 100%.
- *De ce nu Varianta B (Gutenberg `@wordpress/block-editor`):* Aduce React + ~2 MB JS doar pentru `/admin`, state global greu de dublat pe 3 limbi în același formular și blocuri de layout pe care secretara le poate strica ușor.
- *De ce nu Varianta C (Headless WordPress PHP):* Nu poate rula pe Cloudflare Workers + D1; ar reintroduce hosting PHP, mentenanță și riscuri de securitate.

---

## 2. Decuplarea CSS (`/admin` complet independent de site-ul public)

În prezent, `src/layouts/Admin.astro` importă atât `~/styles/global.css`, cât și `~/styles/admin.css`.

- **Obiectiv:** `src/styles/admin.css` devine complet autonom (cu propriul reset și propriile variabile CSS), iar importul `~/styles/global.css` se elimină din `Admin.astro` (și din `AuthShell.astro` dacă depinde de el).
- **Beneficiu:** Site-ul public își poate schimba radical paleta, fonturile și stilul în rework-ul vizual fără să afecteze vreodată panoul `/admin`.
- **Paleta & token-urile `wp-admin` în `src/styles/admin.css`:**
  - Fundal spațiu de lucru: `#f0f0f1`
  - Bara superioară & sidebar: `#1d2327` (submeniuri: `#2c3338`)
  - Accent primar WordPress: `#2271b1` (hover: `#135e96`)
  - Casete / carduri (`postbox`): `#ffffff` cu bordură `1px solid #c3c4c7`
  - Alertă / eroare / bulină necitite: `#d63638`
  - Tipografie UI clară (`system-ui` / `Atkinson Hyperlegible Next`, 13–14px densitate echilibrată).

---

## 3. Stratul 1 — Shell-ul vizual `wp-admin` 1:1

Fișiere vizate: `src/layouts/Admin.astro`, `src/components/admin/AuthShell.astro`, `src/styles/admin.css`, `src/pages/admin/[ui]/index.astro`.

### 3.1 Bara neagră fixă de sus (echivalent `#wpadminbar`, `#1d2327`, `32px` desktop / `46px` touch)
- **Stânga:**
  - Sigiliul Honterus + numele școlii cu sub-link la hover: *Vizitează site-ul* (`/ro/`, `/de/`, `/en/`).
  - Meniu rapid **`+ Adaugă`** cu dropdown direct către creare: *Anunț*, *Document*, *Pagină*, *Proiect*, *Persoană*, *Media*.
- **Dreapta:**
  - Comutator limbă UI admin (`Română` / `Deutsch` via `/admin/ui`).
  - Salut utilizator (`Salut, [Nume]`) cu dropdown spre *Contul meu* (`/admin/cont`) și *Deconectare* (`/admin/logout`).

### 3.2 Meniul lateral întunecat (`160px–200px`, pliabil în bară cu iconițe + sertar pe mobil)
- Fiecare secțiune are iconiță SVG dedicată (`16–20px`) și sub-meniuri la hover/deschidere (exact ca în WordPress):
  - **Panou control** (`/admin`)
  - **Anunțuri** → *Toate anunțurile*, *Adaugă anunț*
  - **Media** → *Bibliotecă media*, *Încarcă fișier*
  - **Documente** → *Toate documentele*, *Adaugă document*
  - **Pagini** → *Toate paginile*
  - **Ghiduri admitere** → *Toate ghidurile*
  - **Proiecte** & **Viața școlară**
  - **Personal & Catedre** → *Personal*, *Catedre*
  - **Istoric (Annales)**
  - **Mesaje** *(cu badge roșu `#d63638` pentru mesajele noi)*
  - *(Doar rol `admin`)* **Setări**, **Utilizatori**, **Redirecționări**, **Jurnal**.

### 3.3 Panoul de control (`src/pages/admin/[ui]/index.astro`)
- Widget-uri clasice pe 2 coloane, cu casete pliabile:
  - **Pe scurt (At a Glance):** număr pagini, anunțuri, documente, personal, ghiduri.
  - **Activitate recentă:** ultimele modificări cu link direct spre editare.
  - **Banner urgent activ** *(specific Honterus)*: previzualizare + butoane rapide *Prelungește 24h* / *Oprește*.
  - **Mesaje noi de la părinți** + **Traduceri în așteptare (DE / EN)**.

---

## 4. Stratul 2 — Editorul Classic 1:1 (`EntityForm.astro`, `Field.astro`, `admin-client.ts`)

### 4.1 Titlu & Legătură permanentă (Permalink)
- Sus, câmp mare pe toată lățimea: *„Introdu titlul aici”*.
- Imediat sub titlu, linia de permalink:
  `Legătură permanentă: https://liceulhonterusbrasov.ro/ro/noutati/[slug]  [Editează]  [Vezi pagina]`
  cu editare inline a slug-ului (`[OK]` / `[Anulează]`).

### 4.2 Butonul `[Adaugă Media / Document]` deasupra editorului
- Deschide o fereastră modală unificată în stil WordPress Media Library cu **2 tab-uri**:
  1. **Încarcă fișiere:** zonă *Drag & Drop* care urcă imagini în R2 (`/api/admin/media/upload`) sau documente PDF/DOCX/XLSX direct în `/admin/documente`.
  2. **Bibliotecă Media & Documente:** grilă vizuală cu căutare pentru poze + listă filtrabilă pentru PDF-uri/documente; un clic pe *„Inserează în pagină”* introduce automat imaginea (`![alt](/img/...)`) sau linkul documentului (`[Titlu document (PDF)](/files/...)`) exact la poziția cursorului.

### 4.3 Tab-uri `Vizual` | `Cod (Markdown)` în colțul dreapta-sus al editorului
- **Mod `Vizual` (implicit):** editor **TipTap (ProseMirror)** cu bara clasică de butoane WordPress:
  - Selector format (`Paragraf`, `Titlu 2`, `Titlu 3`, `Titlu 4`)
  - **Bold**, *Italic*, Listă cu puncte, Listă numerotată, Citat
  - Inserare/Editare link *(cu căutare/autocomplete pe paginile și documentele interne ale școlii)*
  - **Editor vizual de tabele** *(inserează tabel, adaugă/șterge rând sau coloană din clic, fără sintaxă `|---|---|`)*
  - Șterge formatarea, **Undo / Redo**
  - **Paste inteligent din Word / Google Docs / Excel:** păstrează titluri, bold, liste și tabele curate, eliminând stilurile inline inutile.
- **Mod `Cod`:** `<textarea>` Markdown sincronizat bidirecțional cu editorul vizual și cu câmpurile ascunse trimise la `POST` (`bodyMdRo`, `bodyMdDe`, `bodyMdEn`), astfel încât validarea și `renderMarkdown()` de pe server rămân identice.

---

## 5. Stratul 3 — Coloana din dreapta: Metabox-uri pliabile (`postbox`)

În locul sidebar-ului actual, formularul afișează cutii pliabile WordPress:
1. **Metabox „Publicare”:**
   - **Stare:** *Ciornă / Publicat / Arhivat* + `[Editează]`
   - **Data publicării:** *Publică imediat* sau *Pe data de…* + `[Editează]`
   - **Revizii:** `N revizii [Răsfoiește]`
   - Subsol gri (`#f6f7f7`): în stânga link roșu *Mută la arhivă*, în dreapta butonul principal `#2271b1` **`Publică` / `Actualizează`** (+ buton secundar `Salvează ciorna`).
2. **Metabox „Tip / Categorie / Cicluri”:** bife și selectoare curate, ca în WP.
3. **Metabox „Imagine reprezentativă” (Featured Image):** previzualizare mare + *Setează imaginea reprezentativă* / *Elimină imaginea*.

---

## 6. Stratul 4 — Tabelele de listare stil `wp-list-table` (`src/pages/admin/[ui]/[entity]/index.astro`)

- **Filtre rapide de stare cu contoare sub titlu:**
  `Toate (27) | Publicate (25) | Ciorne (2) | Arhivate (0)`
- **Acțiuni în masă (Bulk Actions):** bife pe fiecare rând + selector *Acțiuni în masă* (*Publică*, *Treci în ciornă*, *Arhivează*) susținut de un endpoint dedicat `/api/admin/bulk` (protejat CSRF + `audit()` + `purge()`).
- **Acțiuni rapide la hover sub titlul rândului:**
  `Editează | Editează rapid | Vezi pe site | Arhivează`
- **Editare rapidă inline (`Editează rapid`):** extinde rândul în tabel pentru a schimba pe loc Titlul, Slug-ul, Starea, Categoria și Data, fără reîncărcarea paginii.

---

## 7. Stratul 5 — Extra-opțiunile specifice Honterus (peste WordPress)

1. **Bară trilingvă `Română · Deutsch · English` integrată curat:**
   - Buline de stare per limbă (`● Tradus`, `◐ Ciornă / Actualizat în RO`, `○ Netradus`).
   - La editarea în `DE` sau `EN`, un panou colapsabil de referință arată textul din `Română` + buton *„Copiază structura din Română”* (util pentru tabele și liste lungi).
2. **Istoric de versiuni (Diff & Restore 1-clic):**
   - Tabela `revisions` există deja în `src/db/schema.ts` și înregistrează fiecare salvare prin `revision()`.
   - Adăugăm pagina de vizualizare a diferențelor (comparare versiuni) și butonul *„Restaurează această versiune”*.
3. **Metabox „Banner urgent pe tot site-ul”:**
   - Previzualizare vizuală live a benzii (`info`, `warning`, `critical`) și selector de expirare automată (`bannerUntil`).
4. **Autosave local în browser (`localStorage`):**
   - Salvează automat modificările nesalvate sub cheia `admin:draft:<entity>:<id>` și afișează o bară WordPress sus dacă există o versiune locală mai nouă decât cea din D1.
5. **Editor ordonabil de Pași pentru Ghidurile de Admitere (`ghiduri` → `pasi`)** și lista FAQ.

---

## 8. Implementare pe faze & Invarianți obligatorii

### Ordinea recomandată de implementare
- **Faza 1 (Shell & Decuplare CSS):** `Admin.astro` + `AuthShell.astro` + `admin.css` standalone în stil `wp-admin` + Dashboard (`index.astro`).
- **Faza 2 (Liste `wp-list-table` & Metabox-uri):** `[entity]/index.astro` (taburi stare, row actions, Quick Edit, bulk actions) + structura de `postbox`-uri în `EntityForm.astro`.
- **Faza 3 (Editor Vizual TipTap + Modal Media/Document + Revizii Diff):** instalare pachete TipTap, mod `Vizual | Cod`, paste din Word, editor de tabele, modal unificat Media/Document R2 și ecranul de Revizii.

### Invarianți de păstrat obligatoriu
- **Securitate (`src/server/auth.ts`, `src/server/admin/audit.ts`):** păstrarea rewrite-ului `/admin/<ui>/...`, cookie `__Host-hs`, verificare `_csrf` / `x-csrf` + `Sec-Fetch-Site`, capabilități pe rol (`admin`, `editor`, `translator`), `audit()`, `revision()` și `purge()` la fiecare scriere.
- **Zero cuvinte interzise de CI:** NU folosi nicăieri în `src/` (`*.astro`, `*.ts`, inclusiv în comentarii sau CSS) cuvintele `orar`, `stundenplan` sau `timetable` (`.github/workflows/ci.yml`).
- **Verificare:** `npm run check` (`astro check` + `eslint .`) și `npm run build` trebuie să treacă fără erori la finalul fiecărei faze.
