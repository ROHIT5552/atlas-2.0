> Atlas 2.0 migration: this handbook describes the original v1 system. Use README.md and IMPLEMENTATION_STATUS.md for the active contracts, review controls, launch instructions and known release gates. v1 calculations are retired.

# NewRa Atlas — Developer Handbook & Architecture Guide

Welcome to the **NewRa Atlas** engineering codebase. This handbook provides technical architecture, mathematical formulations, component hierarchies, design tokens, API contracts, SDK patterns, and developer workflows for building and maintaining NewRa Atlas.

---

## 1. Product Overview & Strategic Fitment

**NewRa Atlas** (Product #1 in the NewRa Platform Suite) is the institutional Single Source of Truth (SSoT) for Indian power sector regulation, multi-year tariff orders (MYT), Time-of-Day (TOD) structures, Renewable Energy (RE) open access charges, cross-subsidy surcharges, transmission losses, and renewable banking frameworks across all 28 states and union territories.

### Downstream Product Pipeline Architecture

Atlas provides both an interactive analyst UI and a standardized machine-to-machine API layer that feeds every downstream application in the NewRa ecosystem:

```
                                  ┌─────────────────────────────┐
                                  │         NEWRA ATLAS         │
                                  │ (Statutory Regulatory SSoT) │
                                  └──────────────┬──────────────┘
                                                 │
         ┌───────────────────┬───────────────────┼───────────────────┬───────────────────┐
         │                   │                   │                   │                   │
         ▼                   ▼                   ▼                   ▼                   ▼
  NewRa DealDesk      GridFlex Engine       NewRa Lens          NewRa Guard        NewRa Symphony
 (Term Sheet Builder (Dispatch & Storage (BillScan & Meter   (Statutory Audit &  (Portfolio Dispatch
  & PPA Workspace)       Optimizer)         Audit Engine)     Compliance Monitor)  & Multi-Asset VPP)
```

1. **NewRa DealDesk (PPA Workspace & Term Sheet Builder)**: Consumes Stage 2 Captive 26/51 Equity Structuring schedules and landed cost projections.
2. **GridFlex Commercial Engine**: Consumes 96-block 15-minute dispatch vectors, TOD rate differentials, and DSM penalty matrices for Battery Energy Storage Systems (BESS).
3. **NewRa Lens (BillScan)**: Consumes SERC tariff schedules, 85% billing demand thresholds, and power factor penalty/rebate curves for statutory bill verification.
4. **NewRa Guard**: Consumes compliance rulebooks, captive proportionality audit matrices, and regulatory change impact alerts.
5. **NewRa Symphony & Ledger**: Consumes physical loss waterfalls and monthly energy accounting reconciliation factors.

---

## 2. Technology Stack & System Specifications

| Layer | Technologies | Primary Dependencies |
| :--- | :--- | :--- |
| **Frontend Framework** | React 19, Vite 8 | `react`, `react-dom`, `@vitejs/plugin-react` |
| **UI & Styling** | Tailwind CSS 3, Lucide Icons | `tailwindcss`, `lucide-react`, `clsx`, `tailwind-merge` |
| **Data Visualization** | Recharts | `recharts` (BarChart, ResponsiveContainer, AreaChart, PieChart) |
| **PDF Reporting** | jsPDF, html2canvas | `jspdf`, `html2canvas` (Multi-page canvas slice renderer) |
| **Backend Runtime** | Node.js (v18+) | `express`, `cors` |
| **Database & SSoT** | In-Memory SQLite / Modular JSON | Seed data stored in `server/db/seedData/*.json` |
| **SDK Clients** | Node.js & Python 3.10+ | Fetch-based Node client, `requests`-based Python client |

---

## 3. Directory Layout & File Organization

```text
newra-regulatory-library/
├── DEVELOPER_HANDBOOK.md            # This technical handbook
├── package.json                     # Root orchestrator package
│
├── client/                          # Frontend Application (React + Vite)
│   ├── public/
│   │   ├── brand/                   # NewRa Brand Assets
│   │   │   ├── newra-logo.svg       # Official Brand Mark
│   │   │   └── fonts/               # Institutional Typefaces (Glonto, Instrument Sans, Urbanist)
│   │   └── favicon.ico
│   ├── src/
│   │   ├── App.jsx                  # Master Router with 28 tab views & active context
│   │   ├── main.jsx                 # Vite application entry point
│   │   ├── index.css                # Tailwind imports & brand CSS variables
│   │   ├── components/              # Shared Reusable Components
│   │   │   ├── Sidebar.jsx          # 4-tier navigation (Executive, Explorers, Lifecycle, Downstream)
│   │   │   ├── Header.jsx           # Global search, brand switcher, state dropdown
│   │   │   └── StatusBadge.jsx      # Commission verification badges
│   │   ├── pages/                   # 28 View Screens & Calculation Engines
│   │   │   ├── Dashboard.jsx        # National grid overview & KPI summary
│   │   │   ├── StateMaster.jsx      # 28 States & SERC jurisdiction browser
│   │   │   ├── StateDetail.jsx      # Comprehensive state dossier
│   │   │   ├── DiscomMaster.jsx     # 49+ Operating DISCOMs database
│   │   │   ├── DiscomDetail.jsx     # DISCOM-level tariff schedules & orders
│   │   │   ├── TariffMaster.jsx     # Multi-year tariff order (MYT) schedule library
│   │   │   ├── TodVisualizer.jsx    # Interactive 24-hr & 96-block TOD rate curves
│   │   │   ├── OpenAccessExplorer.jsx # Transmission, wheeling, CSS, and AS charges
│   │   │   ├── BankingExplorer.jsx  # Banking cycle, in-kind deductions, and lapse rules
│   │   │   ├── LandedCostCalculator.jsx # 3-Route LCoP waterfall (Captive vs 3rd Party vs GEOA)
│   │   │   ├── CaptiveStructuringEngine.jsx # Rule 3(1) 26/51 & Proportionality Engine
│   │   │   ├── SettlementWaterfallEngine.jsx # 5-Tier Loss Waterfall & 4-Slot TOD Matrix
│   │   │   ├── BillAuditEngine.jsx  # DISCOM bill discrepancy auditor & 85% rule
│   │   │   ├── Comparator.jsx       # 4-jurisdiction side-by-side benchmark matrix
│   │   │   ├── DownstreamAppsHub.jsx# Live interactive sandbox for all 10 downstream apps
│   │   │   ├── ApiDocs.jsx          # Interactive Swagger-style documentation
│   │   │   └── AdminPanel.jsx       # Regulatory ingestion, MYT editor, audit logs
│   │   ├── services/
│   │   │   └── api.js               # Centralized frontend API client
│   │   └── utils/
│   │       ├── exportUtils.js       # CSV & JSON data export helpers
│   │       └── pdfExportUtils.js    # Multi-page institutional PDF export engine
│   └── package.json
│
├── server/                          # Backend API & Regulatory Database
│   ├── server.js                    # Express HTTP server on Port 8000 (serves API & client/dist)
│   ├── test-rigorous-audit.js       # 28-point forensic mathematical test suite
│   ├── db/
│   │   ├── database.js              # Central QueryEngine & business calculation logic
│   │   ├── seedData/                # Static JSON regulatory datasets
│   │   │   ├── states.json          # State SERCs and jurisdictions
│   │   │   ├── discoms.json         # Distribution licensee profiles
│   │   │   ├── tariffs.json         # HT/LT retail tariff rates
│   │   │   ├── tod_rules.json       # TOD time slots & peak multipliers
│   │   │   ├── oa_charges.json      # CSS, AS, wheeling & transmission charges
│   │   │   ├── loss_rules.json      # Voltage-specific STU & wheeling losses
│   │   │   ├── banking_rules.json   # Banking windows, charges & APPC terms
│   │   │   └── regulations.json     # Primary statutory orders & Gazettes
│   └── package.json
│
└── sdk/                             # Downstream Integration Libraries
    ├── node/
    │   └── NewRaAtlasClient.js      # Zero-dependency Node.js client
    └── python/
        └── newra_atlas_client.py    # Python 3 client for notebooks & services
```

---

## 4. Core Regulatory Calculations & Mathematical Models

### 4.1. Captive Structuring & Rule 3(1) Proportionality Engine
* **File:** `server/db/database.js` (`queryEngine.structureCaptiveEquity`) & `client/src/pages/CaptiveStructuringEngine.jsx`
* **Governing Statute:** Rule 3 of the Electricity Rules, 2005; Supreme Court of India judgments in *Dakshin Haryana Bijli Vitran Nigam v. DLF* and *Cadbury India*.

#### Statutory Requirements:
1. **Equity Holding Rule:** Captive consumers must hold at least **26%** of proprietary equity shares with voting rights in the Special Purpose Vehicle (SPV) generating plant.
2. **Consumption Rule:** Captive consumers must collectively consume at least **51%** of the net annual energy generated:
   $$\text{Min Captive Draw (MU)} = \text{Annual Generation (MU)} \times 0.51$$
3. **Proportionality Rule (Rule 3(1)(a)(i) Proviso):** In a multi-consumer Group Captive SPV, each captive user's energy consumption must be in proportion to their shareholding within a strict **$\pm 10\%$ tolerance band**:
   $$\text{Equity Share of Captive Pool}_i = \frac{\text{Equity}_i}{\sum_{k=1}^n \text{Equity}_k}$$
   $$\text{Consumption Share of Captive Pool}_i = \frac{\text{Draw}_i}{\sum_{k=1}^n \text{Draw}_k}$$
   $$\text{Deviation}_i = \left| \frac{\text{Consumption Share}_i - \text{Equity Share}_i}{\text{Equity Share}_i} \right| \times 100 \le 10.0\%$$

If any captive user's deviation exceeds 10%, captive status is disqualified, and the entire volume is treated as Third-Party Open Access, with retroactive Cross-Subsidy Surcharge (CSS) and Additional Surcharge (AS) liabilities.

---

### 4.2. Physical Loss Waterfall & TOD Settlement Engine
* **File:** `server/db/database.js` (`queryEngine.simulateSettlementWaterfall`) & `client/src/pages/SettlementWaterfallEngine.jsx`
* **Governing Rules:** SERC Open Access Regulations & State Grid Codes.

#### 5-Tier Loss Degradation:
1. **Gross Injection ($E_{\text{gross}}$)**: Ex-bus meter reading at generation plant.
2. **STU Transmission Loss ($L_{\text{stu}}\%$)**:
   $$E_{\text{stu\_net}} = E_{\text{gross}} \times \left(1 - \frac{L_{\text{stu}}}{100}\right)$$
3. **DISCOM Wheeling Loss ($L_{\text{wh}}\%$)**:
   $$E_{\text{perimeter}} = E_{\text{stu\_net}} \times \left(1 - \frac{L_{\text{wh}}}{100}\right)$$
4. **In-Kind Banking Deduction ($B_{\text{charge}}\%$)**:
   $$E_{\text{creditable}} = E_{\text{perimeter}} \times \left(1 - \frac{B_{\text{charge}}}{100}\right)$$
5. **Cumulative Technical Loss**:
   $$\text{Loss}_{\text{cumulative}}\% = \frac{E_{\text{gross}} - E_{\text{creditable}}}{E_{\text{gross}}} \times 100$$

#### TOD Slot-Wise Settlement & Peak Restriction:
Instead of treating energy as a single 24-hour pool, the engine reconciles generation and drawal across **4 discrete TOD slots**:
* Slot 1: *Night Off-Peak* (22:00 – 06:00, 0.85x base tariff)
* Slot 2: *Morning Normal* (06:00 – 10:00, 1.00x base tariff)
* Slot 3: *Solar Peak Generation* (10:00 – 18:00, 1.00x base tariff)
* Slot 4: *Evening Peak* (18:00 – 22:00, 1.20x base tariff)

**MERC/GERC Restriction Rule:** Energy banked during daytime off-peak hours **CANNOT** be drawn during Evening Peak (18:00 – 22:00). In Maharashtra and Gujarat, `peak_draw_prohibited = true`. Any consumption during this slot is unhedged and billed at full DISCOM retail TOD rates.

---

### 4.3. Statutory DISCOM Bill Audit Engine
* **File:** `server/db/database.js` (`queryEngine.auditDiscomBill`) & `client/src/pages/BillAuditEngine.jsx`
* **Governing Statute:** State Electricity Supply Codes & HT Industrial Tariff Schedules.

#### Mathematical Formulations:
1. **Billing Demand Floor:**
   $$\text{Billing Demand (kVA)} = \max\left(\text{Recorded MD}, 0.85 \times \text{Contract Demand}, 100\text{ kVA}\right)$$
2. **Penal Demand Surcharge for Overdraw:**
   If $\text{Recorded MD} > \text{Contract Demand}$:
   $$\text{Overdraw Quantity} = \text{Recorded MD} - \text{Contract Demand}$$
   $$\text{Penal Surcharge} = \text{Overdraw Quantity} \times \text{Demand Rate} \times 1.50$$
3. **Power Factor Incentive / Penalty (SERC Multi-Tier):**
   * If $PF \ge 0.95$: Rebate of $0.5\%$ of energy charge per $0.01$ point above $0.95$ (capped at $3.5\%$).
   * If $PF < 0.90$: Penalty of $1.0\%$ per $0.01$ point below $0.90$. If $PF < 0.85$, penalty escalates to $5.0\% + 2.0\%$ per $0.01$ drop.
   * **Defensive Clamping:** Input $PF$ is safely clamped between $0.50 \le PF \le 1.00$ to prevent divide-by-zero crashes.

---

### 4.4. Landed Cost-of-Power (LCoP) & National Tariff Policy 20% CSS Cap
* **File:** `client/src/pages/LandedCostCalculator.jsx`
* **Governing Rules:** National Tariff Policy 2016 (Para 8.5.1) & Central Green Energy Open Access (GEOA) Rules 2022.

#### Formulations:
1. **National Tariff Policy 20% CSS Cap:**
   $$\text{Tariff Category Base} = \text{Energy Charge} + \text{FAC/FPPAS}$$
   $$\text{CSS}_{\text{applied}} = \min\left(\text{CSS}_{\text{tariff}}, 0.20 \times \text{Tariff Category Base}\right)$$
2. **Procurement Route Comparison:**
   * **Route 1: Group Captive (26/51):** $\text{CSS} = ₹0.00$, $\text{AS} = ₹0.00$ (100% statutory exemption).
   * **Route 2: Third-Party Bilateral PPA:** Full $\text{CSS}_{\text{capped}}$ + Additional Surcharge ($AS$) + Wheeling + Transmission.
   * **Route 3: Green Energy Open Access (GEOA):** $\text{AS} = ₹0.00$ (Rule 9(2) exemption) + $\text{CSS}_{\text{capped}}$ (concessionary green rate in applicable states).

---

## 5. Design System & Brand Kit Tokens

NewRa Atlas follows the official NewRa brand kit guidelines. All pages, modals, and charts must strictly use these tokens:

### 5.1. Color Palette

| Token Name | Hex Code | Tailwind Equivalent / Usage |
| :--- | :--- | :--- |
| **NewRa Midnight Navy** | `#09193C` | Primary cards, brand banners, headers |
| **NewRa Deep Dark** | `#07122A` / `#0B0F19` | Application background, container canvas |
| **NewRa Teal** | `#28B8B4` | Primary brand accent, KPI values, active tabs |
| **NewRa Teal Hover** | `#7CD9D6` | Hover state for primary action buttons |
| **Royal Blue** | `#2D50A1` | Card borders, secondary outlines, subtle glows |
| **Energy Coral / Amber** | `#F79050` | Alerts, Stage badges, generation volumes |
| **Slate Text Primary** | `#FFFFFF` | Headings, primary metrics |
| **Slate Text Secondary** | `#C6CBD9` | Body descriptions, table captions |

### 5.2. Typography
Local fonts are loaded from `/brand/fonts/`:
* **Headings:** `font-['Glonto']` or `font-['Urbanist']` (Display and section titles)
* **Body / UI:** `font-['Instrument_Sans']` or standard sans-serif
* **Numbers / Metrics / Currency:** `font-mono` (kVAh, Rs/kWh, percentages)

---

## 6. Universal High-Resolution PDF Export Engine

The PDF export subsystem is implemented in [`client/src/utils/pdfExportUtils.js`](file:///C:/Users/dhruv/.gemini/antigravity/scratch/newra-regulatory-library/client/src/utils/pdfExportUtils.js).

### Features:
1. **Multi-Page Pagination:** Avoids single-canvas stretching and awkward horizontal line splits by slicing into dedicated page-buffer canvases.
2. **Institutional Running Headers & Footers:** Adds a branded `#09193C` header with report title and date, and an institutional footer with dynamic `"Page X of Y"` pagination.
3. **Clean Print Mode:** Automatically strips interactive UI controls (`button`, `input[type="range"]`, `.no-print`) before rasterization.
4. **Fallback:** If canvas generation fails, it falls back to native `window.print()`.

### Usage Pattern:
```javascript
import { exportElementToPDF } from '../utils/pdfExportUtils';

// In your React Component:
const handleExport = async () => {
  await exportElementToPDF({
    elementId: 'report-container-id',
    fileName: 'NewRa_Statutory_Report',
    reportTitle: 'Captive Compliance Audit Certificate',
    entityName: 'SPV Structuring'
  });
};
```

---

## 7. REST API Architecture & Reference

The backend Express server runs on **Port 8000** and serves all endpoints prefixed with `/api`.

### 7.1. Core Metadata Endpoints
* `GET /api/stats` — High-level dashboard counters (States, DISCOMs, Tariffs, Verified %).
* `GET /api/states` — List of 28 states with regulator name, DISCOM count, and verification status.
* `GET /api/states/:id` — Detailed state regulatory profile.
* `GET /api/discoms` — List of 49 operating distribution companies.
* `GET /api/tariffs` — HT & LT tariff schedules filtered by state, DISCOM, category, and voltage.
* `GET /api/tod` — Time-of-day slots, hour definitions, and peak tariff multipliers.
* `GET /api/open-access` — Wheeling, transmission, CSS, and additional surcharges.
* `GET /api/banking` — Renewable banking periods, in-kind charges, and settlement cycles.
* `GET /api/compare` — Side-by-side comparison matrix for up to 4 states or DISCOMs.

### 7.2. Lifecycle & Calculation Engines
* `POST /api/v1/atlas/lifecycle/captive-structuring` — Rule 3(1) equity allocation and $\pm 10\%$ proportionality verification.
* `GET /api/v1/atlas/lifecycle/settlement-waterfall` — 5-tier physical loss degradation and 4-slot TOD settlement matrix.
* `GET /api/v1/atlas/lifecycle/bill-audit` — Statutory DISCOM bill discrepancy audit, 85% rule, and power factor analysis.
* `GET /api/v1/atlas/lifecycle/dispatch-vector-96` — 96-block 15-minute dispatch vector for GridFlex and BESS modeling.
* `GET /api/v1/atlas/lifecycle/change-impact` — Simulation of MYT tariff order shifts on captive and third-party portfolios.

### 7.3. Downstream Platform Contracts
* `GET /api/v1/atlas/eligibility/consumer` — Open access consumer threshold validator (100 kW GEOA vs 1 MW Conventional).
* `GET /api/v1/atlas/eligibility/generator` — Interconnection and connectivity feasibility checker.
* `GET /api/v1/atlas/gridflex/settlement-rules` — Commercial rules for GridFlex settlement engine.
* `GET /api/v1/atlas/guard/compliance-rules` — Statutory rulebook for NewRa Guard compliance tracker.
* `GET /api/v1/atlas/passport/generate` — Comprehensive PDF-ready regulatory passport data payload.

---

## 8. Downstream SDKs (Node.js & Python)

Pre-built, zero-dependency SDKs are maintained under [`sdk/`](file:///C:/Users/dhruv/.gemini/antigravity/scratch/newra-regulatory-library/sdk).

### 8.1. Node.js Client (`sdk/node/NewRaAtlasClient.js`)
```javascript
const NewRaAtlasClient = require('./sdk/node/NewRaAtlasClient');

const client = new NewRaAtlasClient({ baseUrl: 'http://localhost:8000' });

async function run() {
  // Audit Captive SPV Proportionality
  const captiveAudit = await client.structureCaptiveEquity({
    plant_capacity_mw: 10,
    annual_generation_mu: 17.5,
    captive_users: [
      { name: 'Anchor Consumer', equity_share_pct: 18, annual_consumption_mu: 12 },
      { name: 'Co-Captive User', equity_share_pct: 8, annual_consumption_mu: 5.3 }
    ]
  });
  console.log('Compliance Status:', captiveAudit.compliance_verdict.status);

  // Audit DISCOM Bill
  const billAudit = await client.auditDiscomBill({
    discom_id: 'msedcl',
    contract_demand_kva: 2000,
    recorded_md_kva: 1850,
    billed_units_kwh: 850000,
    pf: 0.95
  });
  console.log('Discrepancy:', billAudit.audit_summary.discrepancy_amount_inr);
}
```

### 8.2. Python Client (`sdk/python/newra_atlas_client.py`)
```python
from sdk.python.newra_atlas_client import NewRaAtlasClient

client = NewRaAtlasClient(base_url="http://localhost:8000")

# Fetch 96-block TOD dispatch vector for GridFlex BESS optimization
vector_96 = client.get_96_block_dispatch_vector(state_id="maharashtra")
print(f"Generated {vector_96['total_blocks']} time blocks for {vector_96['discom']}")
```

---

## 9. Developer Setup & Workflow

### 9.1. Prerequisites
* **Node.js**: v18.0.0 or higher
* **npm**: v9.0.0 or higher
* **Operating System**: Windows / macOS / Linux

### 9.2. Installation & Setup
From the project root:

```powershell
# 1. Install Server Dependencies
cd server
npm install

# 2. Install Client Dependencies
cd ../client
npm install
```

### 9.3. Running Development Servers
* **Backend API Server (Port 8000):**
  ```powershell
  cd server
  node server.js
  ```
* **Frontend Vite Dev Server (Port 3000):**
  ```powershell
  cd client
  npm.cmd run dev
  ```
* Access the UI at: **`http://localhost:3000`**

### 9.4. Production Build & Serving
To compile the client bundle and serve it directly from Express:
```powershell
# Build client bundle
cd client
npm.cmd run build

# Start production server
cd ../server
node server.js
```
* Access the production application at: **`http://localhost:8000`**

### 9.5. Running the Forensic Test Suite
Execute the 28-point regulatory verification suite to test calculations and boundary handling:
```powershell
cd server
node test-rigorous-audit.js
```

---

## 10. Engineering Best Practices & Contribution Guidelines

1. **Defensive Mathematical Clamping:** Always clamp inputs to prevent `NaN` or `Infinity` traps (e.g., $PF$ between $0.50$ and $1.00$, Contract Demand $\ge 1$).
2. **Statutory Integrity:** Never hardcode arbitrary formulas. Every rate, loss, and formula must cite the applicable SERC Tariff Order, Electricity Rules 2005, or National Tariff Policy 2016.
3. **No Raw Alert Popups:** All user-facing feedback must use non-blocking toast notifications or styled modal dialogs. Never invoke native `window.alert()`.
4. **Responsive Table Containers:** All tables with more than 4 columns must be wrapped in `overflow-x-auto` with a specified `min-w-[700px]` and sticky parameter labels to prevent column squishing on enterprise laptops (1280px / 1366px).
5. **PDF Print Safety:** Ensure cards targeted for PDF export include the appropriate padding and structure without floating overflow elements.
