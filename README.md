# QueEase — Smart Salon Booking & Queue Elimination

Final Year Project (Subhan Altaf & Zarkhan Altaf, Evaluator: Sir Zaigham).

## Tech Stack
- **Frontend:** React.js (Vite), Socket.IO Client, Leaflet Map, Google Fonts (`Exo 2` for headings, `Cormorant Infant` for descriptions/paragraphs), Pixabay salon photography background.
- **Backend:** Node.js, Express.js, Socket.IO, JWT + `bcryptjs`, built-in SQLite (`node:sqlite`).

## Running Locally
1. **Start Backend API (Port 5000):**
   ```powershell
   cd backend
   npm start
   ```
2. **Start Frontend App (Port 5173):**
   ```powershell
   cd frontend
   npm run dev
   ```
3. Open `http://localhost:5173` in your browser.

## Seeded Demo Accounts (Password: `Password123!`)
- **Customer:** `customer@queease.pk` (Subhan Altaf)
- **Salon (Eligible Wallet PKR 1500):** `salon@queease.pk` (Royal Edge Grooming Lounge)
- **Salon (Eligible Wallet PKR 950):** `crown@queease.pk` (Crown & Blade Studio)
- **Salon (Low Balance PKR 250 — tests PKR 400 gate):** `heritage@queease.pk` (Heritage Barber House)
- **Admin:** `admin@queease.pk` (Sir Zaigham)
