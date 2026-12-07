// Qurbani Hissa Manager — D1 schema + demo seed data (single source of truth).
// Used by build.mjs to generate schema.sql / seed.sql for the D1 REST API,
// and by the Worker itself for the owner-only "Reset demo data" action.
//
// Demo figures (all reconcile exactly — see Money & P&L page):
//   Share dues (all groups): g1 7x45,000 = 315,000; g2 7x44,000 = 308,000;
//     g3 7x46,000 = 322,000; g4 1x38,000 = 38,000  =>  TOTAL 983,000
//   Collected from members: g1 250,000 + g2 264,000 + g3 322,000 + g4 38,000
//     =>  874,000  (13 payments, one per member)
//   Member dues outstanding: g1 65,000 + g2 44,000  =>  109,000
//   Costs (all payable, none settled yet in the demo):
//     animal purchase 905,000 (290,000 + 285,000 + 295,000 + 35,000)
//     transport 13,000 (5,000 + 4,000 + 4,000 + 0)
//     feed 15,000 (5,000 x 3 cows)
//     qasai fees 50,000 (Ramzan 15,000 x 2 cows = 30,000; Bashir 12,000 + 8,000 = 20,000)
//     =>  TOTAL COSTS 983,000
//   TOTAL OUTSTANDING = dues 109,000 + costs payable 983,000  =>  1,092,000
//   Donations (charity, separate ledger): 15,000 + 12,000 + 9,000  =>  36,000
//   Season balances exactly when all dues are collected:
//     total dues 983,000 = total costs 983,000.
//   Meat: g3 slaughtered + distributed — total 168 kg; members 147 kg
//     (21 kg/share); charity third-share 21 kg (3 x 7 kg).
//   Madrasa collective (own account, separate from season money):
//     Jamia Ashrafia — 12 donors x 25,000 = 300,000; 2 pooled cows;
//     meat to kitchen 90 kg, to the poor 60 kg.
// Demo logins (SHA-256 hashes; plaintext in the spec, never in URLs):
//   organiser / qurbani123 (full access), manager / manager123 (everything
//   except Settings/Roles/demo-reset/group delete), member / member123
//   (Ahmed Iqbal, m1 — own group/share/payment/meat only, no money).

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, role TEXT NOT NULL, display_name TEXT NOT NULL, member_id INTEGER)`,
  `CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS groups (id INTEGER PRIMARY KEY, name TEXT NOT NULL, animal_type TEXT NOT NULL, shares INTEGER NOT NULL, share_rate INTEGER NOT NULL, total_cost INTEGER NOT NULL, status TEXT NOT NULL, notes TEXT, slaughter_date TEXT, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS members (id INTEGER PRIMARY KEY, group_id INTEGER NOT NULL, name TEXT NOT NULL, phone TEXT, cnic TEXT, shares INTEGER NOT NULL, paid INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS animals (id INTEGER PRIMARY KEY, group_id INTEGER NOT NULL, mandi TEXT, seller TEXT, price INTEGER NOT NULL, weight_kg INTEGER, breed TEXT, age_note TEXT, vet_check INTEGER NOT NULL DEFAULT 0, transport_cost INTEGER NOT NULL DEFAULT 0, feed_cost INTEGER NOT NULL DEFAULT 0, note TEXT)`,
  `CREATE TABLE IF NOT EXISTS qasai (id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT, rate_cow INTEGER NOT NULL, rate_goat INTEGER NOT NULL, skill_note TEXT, past_jobs INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS slots (id INTEGER PRIMARY KEY, group_id INTEGER NOT NULL, qasai_id INTEGER NOT NULL, slot_date TEXT NOT NULL, slot_day TEXT NOT NULL, slot_time TEXT NOT NULL, location TEXT, status TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS meat (id INTEGER PRIMARY KEY, group_id INTEGER NOT NULL, total_weight_kg INTEGER NOT NULL, member_kg INTEGER NOT NULL, charity_kg INTEGER NOT NULL, note TEXT)`,
  `CREATE TABLE IF NOT EXISTS meat_collection (id INTEGER PRIMARY KEY, group_id INTEGER NOT NULL, member_id INTEGER NOT NULL, weight_kg INTEGER NOT NULL, collected INTEGER NOT NULL DEFAULT 0, receiver_name TEXT, signed_off INTEGER NOT NULL DEFAULT 0, collected_date TEXT)`,
  `CREATE TABLE IF NOT EXISTS charity (id INTEGER PRIMARY KEY, group_id INTEGER NOT NULL, recipient TEXT NOT NULL, weight_kg INTEGER NOT NULL, kind TEXT NOT NULL, dist_date TEXT, note TEXT)`,
  `CREATE TABLE IF NOT EXISTS payments (id INTEGER PRIMARY KEY, member_id INTEGER NOT NULL, group_id INTEGER NOT NULL, amount INTEGER NOT NULL, method TEXT NOT NULL, payment_date TEXT NOT NULL, note TEXT, receipt_no TEXT)`,
  `CREATE TABLE IF NOT EXISTS costs (id INTEGER PRIMARY KEY, group_id INTEGER NOT NULL, category TEXT NOT NULL, amount INTEGER NOT NULL, paid INTEGER NOT NULL DEFAULT 0, note TEXT)`,
  `CREATE TABLE IF NOT EXISTS expenses (id INTEGER PRIMARY KEY, category TEXT NOT NULL, amount INTEGER NOT NULL, group_id INTEGER, expense_date TEXT NOT NULL, note TEXT)`,
  `CREATE TABLE IF NOT EXISTS donations (id INTEGER PRIMARY KEY, donor_name TEXT NOT NULL, phone TEXT, amount INTEGER NOT NULL, method TEXT NOT NULL, donation_date TEXT NOT NULL, purpose TEXT, note TEXT)`,
  `CREATE TABLE IF NOT EXISTS madrasa (id INTEGER PRIMARY KEY, name TEXT NOT NULL, contact TEXT, animals_pooled INTEGER NOT NULL, meat_kitchen_kg INTEGER NOT NULL, meat_poor_kg INTEGER NOT NULL, note TEXT)`,
  `CREATE TABLE IF NOT EXISTS madrasa_donors (id INTEGER PRIMARY KEY, madrasa_id INTEGER NOT NULL, donor_name TEXT NOT NULL, phone TEXT, amount INTEGER NOT NULL, receipt_no TEXT NOT NULL, donation_date TEXT NOT NULL)`,
  // Single-use submission tokens (double-submit protection). used_at = 0
  // means issued but not yet consumed; rows older than 24h are pruned.
  `CREATE TABLE IF NOT EXISTS idempotency_keys (key TEXT PRIMARY KEY, action TEXT NOT NULL, created_at INTEGER NOT NULL, used_at INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
];

// No migrations yet — fresh database.
export const MIGRATIONS = [];

// Every statement is a complete INSERT/DELETE; no semicolons inside literals.
export const SEED = [
  `DELETE FROM sessions`,
  `DELETE FROM users`,
  `DELETE FROM groups`,
  `DELETE FROM members`,
  `DELETE FROM animals`,
  `DELETE FROM qasai`,
  `DELETE FROM slots`,
  `DELETE FROM meat`,
  `DELETE FROM meat_collection`,
  `DELETE FROM charity`,
  `DELETE FROM payments`,
  `DELETE FROM costs`,
  `DELETE FROM expenses`,
  `DELETE FROM donations`,
  `DELETE FROM madrasa`,
  `DELETE FROM madrasa_donors`,
  `DELETE FROM idempotency_keys`,
  `DELETE FROM settings`,
  // Users (demo logins; password hashes are SHA-256 of the demo passwords)
  `INSERT INTO users (id, username, password_hash, role, display_name, member_id) VALUES (1, 'organiser', 'cc4fb29c2f7ed83376ca8e748b9b78a2a3569fa6b203c66e2c4f42004562db4c', 'organiser', 'Qurbani Organiser', NULL)`,
  `INSERT INTO users (id, username, password_hash, role, display_name, member_id) VALUES (2, 'manager', '866485796cfa8d7c0cf7111640205b83076433547577511d81f8030ae99ecea5', 'manager', 'Group Manager', NULL)`,
  `INSERT INTO users (id, username, password_hash, role, display_name, member_id) VALUES (3, 'member', '5600376e863d2f57a053518f324ad3840b0bc2348b573af281a7b7cbe7a228c6', 'member', 'Ahmed Iqbal', 1)`,
  // Groups: 4 animals, 22 shares, total dues 983,000
  `INSERT INTO groups (id, name, animal_type, shares, share_rate, total_cost, status, notes, slaughter_date, created_at) VALUES (1, 'Al-Rehman Family Cow', 'Cow', 7, 45000, 315000, 'Full', 'Family group', '2027-06-17', '2026-11-24')`,
  `INSERT INTO groups (id, name, animal_type, shares, share_rate, total_cost, status, notes, slaughter_date, created_at) VALUES (2, 'Green Town Neighbours', 'Cow', 7, 44000, 308000, 'Full', 'Neighbourhood group', '2027-06-17', '2026-11-24')`,
  `INSERT INTO groups (id, name, animal_type, shares, share_rate, total_cost, status, notes, slaughter_date, created_at) VALUES (3, 'Iqbal Street Collective', 'Cow', 7, 46000, 322000, 'Distributed', 'Meat distribution completed', '2027-06-17', '2026-11-24')`,
  `INSERT INTO groups (id, name, animal_type, shares, share_rate, total_cost, status, notes, slaughter_date, created_at) VALUES (4, 'Individual Goat', 'Goat', 1, 38000, 38000, 'Full', 'One complete animal', '2027-06-18', '2026-11-24')`,
  // Members: 13 — paid sums to 874,000; dues outstanding 109,000 (g1 65,000 + g2 44,000)
  `INSERT INTO members (id, group_id, name, phone, cnic, shares, paid, created_at) VALUES (1, 1, 'Ahmed Iqbal', '03001234567', '3520212345671', 1, 45000, '2026-11-24')`,
  `INSERT INTO members (id, group_id, name, phone, cnic, shares, paid, created_at) VALUES (2, 1, 'Usman Ali', '03011234567', '3520223456782', 2, 45000, '2026-11-24')`,
  `INSERT INTO members (id, group_id, name, phone, cnic, shares, paid, created_at) VALUES (3, 1, 'Bilal Ahmed', '03021234567', '3520234567893', 1, 25000, '2026-11-24')`,
  `INSERT INTO members (id, group_id, name, phone, cnic, shares, paid, created_at) VALUES (4, 1, 'Hamza Khan', '03031234567', '3520245678904', 1, 45000, '2026-11-24')`,
  `INSERT INTO members (id, group_id, name, phone, cnic, shares, paid, created_at) VALUES (5, 1, 'Saad Raza', '03041234567', '3520256789015', 2, 90000, '2026-11-24')`,
  `INSERT INTO members (id, group_id, name, phone, cnic, shares, paid, created_at) VALUES (6, 2, 'Ali Hassan', '03051234567', '3520267890126', 2, 88000, '2026-11-24')`,
  `INSERT INTO members (id, group_id, name, phone, cnic, shares, paid, created_at) VALUES (7, 2, 'Fahad Malik', '03061234567', '3520278901237', 1, 44000, '2026-11-24')`,
  `INSERT INTO members (id, group_id, name, phone, cnic, shares, paid, created_at) VALUES (8, 2, 'Danish Shah', '03071234567', '3520289012348', 2, 44000, '2026-11-24')`,
  `INSERT INTO members (id, group_id, name, phone, cnic, shares, paid, created_at) VALUES (9, 2, 'Zain Abbas', '03081234567', '3520290123459', 2, 88000, '2026-11-24')`,
  `INSERT INTO members (id, group_id, name, phone, cnic, shares, paid, created_at) VALUES (10, 3, 'Umar Farooq', '03091234567', '3520201234561', 2, 92000, '2026-11-24')`,
  `INSERT INTO members (id, group_id, name, phone, cnic, shares, paid, created_at) VALUES (11, 3, 'Tariq Mehmood', '03101234567', '3520211234562', 2, 92000, '2026-11-24')`,
  `INSERT INTO members (id, group_id, name, phone, cnic, shares, paid, created_at) VALUES (12, 3, 'Nadeem Akhtar', '03111234567', '3520221234563', 3, 138000, '2026-11-24')`,
  `INSERT INTO members (id, group_id, name, phone, cnic, shares, paid, created_at) VALUES (13, 4, 'Haji Abdul Rehman', '03121234567', '3520231234564', 1, 38000, '2026-11-24')`,
  // Payments: 13 rows, one per member, total 874,000
  `INSERT INTO payments (id, member_id, group_id, amount, method, payment_date, note, receipt_no) VALUES (1, 1, 1, 45000, 'Cash', '2026-11-10', 'Full share', 'R-001')`,
  `INSERT INTO payments (id, member_id, group_id, amount, method, payment_date, note, receipt_no) VALUES (2, 2, 1, 45000, 'JazzCash', '2026-11-11', 'Part payment — 1 of 2 shares', 'R-002')`,
  `INSERT INTO payments (id, member_id, group_id, amount, method, payment_date, note, receipt_no) VALUES (3, 3, 1, 25000, 'Cash', '2026-11-12', 'Part payment', 'R-003')`,
  `INSERT INTO payments (id, member_id, group_id, amount, method, payment_date, note, receipt_no) VALUES (4, 4, 1, 45000, 'Bank transfer', '2026-11-12', 'Full share', 'R-004')`,
  `INSERT INTO payments (id, member_id, group_id, amount, method, payment_date, note, receipt_no) VALUES (5, 5, 1, 90000, 'Cash', '2026-11-13', 'Full — 2 shares', 'R-005')`,
  `INSERT INTO payments (id, member_id, group_id, amount, method, payment_date, note, receipt_no) VALUES (6, 6, 2, 88000, 'Cash', '2026-11-13', 'Full — 2 shares', 'R-006')`,
  `INSERT INTO payments (id, member_id, group_id, amount, method, payment_date, note, receipt_no) VALUES (7, 7, 2, 44000, 'JazzCash', '2026-11-14', 'Full share', 'R-007')`,
  `INSERT INTO payments (id, member_id, group_id, amount, method, payment_date, note, receipt_no) VALUES (8, 8, 2, 44000, 'Cash', '2026-11-14', 'Part payment — 1 of 2 shares', 'R-008')`,
  `INSERT INTO payments (id, member_id, group_id, amount, method, payment_date, note, receipt_no) VALUES (9, 9, 2, 88000, 'Bank transfer', '2026-11-15', 'Full — 2 shares', 'R-009')`,
  `INSERT INTO payments (id, member_id, group_id, amount, method, payment_date, note, receipt_no) VALUES (10, 10, 3, 92000, 'Cash', '2026-11-15', 'Full — 2 shares', 'R-010')`,
  `INSERT INTO payments (id, member_id, group_id, amount, method, payment_date, note, receipt_no) VALUES (11, 11, 3, 92000, 'JazzCash', '2026-11-16', 'Full — 2 shares', 'R-011')`,
  `INSERT INTO payments (id, member_id, group_id, amount, method, payment_date, note, receipt_no) VALUES (12, 12, 3, 138000, 'Cash', '2026-11-16', 'Full — 3 shares', 'R-012')`,
  `INSERT INTO payments (id, member_id, group_id, amount, method, payment_date, note, receipt_no) VALUES (13, 13, 4, 38000, 'Cash', '2026-11-17', 'Full — goat', 'R-013')`,
  // Animals: purchase 905,000; transport 13,000; feed 15,000
  `INSERT INTO animals (id, group_id, mandi, seller, price, weight_kg, breed, age_note, vet_check, transport_cost, feed_cost, note) VALUES (1, 1, 'Multan Mandi', 'Ch. Barkat Ali', 290000, 420, 'Sahiwal', '2.5 years', 1, 5000, 5000, 'Healthy, vet checked')`,
  `INSERT INTO animals (id, group_id, mandi, seller, price, weight_kg, breed, age_note, vet_check, transport_cost, feed_cost, note) VALUES (2, 2, 'Multan Mandi', 'Malik Ashfaq', 285000, 400, 'Cholistani', '3 years', 1, 4000, 5000, 'Healthy, vet checked')`,
  `INSERT INTO animals (id, group_id, mandi, seller, price, weight_kg, breed, age_note, vet_check, transport_cost, feed_cost, note) VALUES (3, 3, 'Multan Mandi', 'Haji Kareem', 295000, 450, 'Sahiwal', '3 years', 1, 4000, 5000, 'Healthy, vet checked — slaughtered')`,
  `INSERT INTO animals (id, group_id, mandi, seller, price, weight_kg, breed, age_note, vet_check, transport_cost, feed_cost, note) VALUES (4, 4, 'Multan Mandi', 'Sardar Nawaz', 35000, 45, 'Beetal', '1 year', 1, 0, 0, 'Healthy, vet checked')`,
  // Qasai: 2 — Ramzan (g1+g3, 15,000/cow = 30,000), Bashir (g2 cow 12,000 + goat 8,000 = 20,000)
  `INSERT INTO qasai (id, name, phone, rate_cow, rate_goat, skill_note, past_jobs) VALUES (1, 'Ustad Ramzan', '03011223344', 15000, 8000, '25 years — cows, clean cuts', 340)`,
  `INSERT INTO qasai (id, name, phone, rate_cow, rate_goat, skill_note, past_jobs) VALUES (2, 'Ustad Bashir', '03022334455', 12000, 8000, '18 years — cows and goats', 210)`,
  // Costs: total 983,000, all unpaid (payable) in the demo
  `INSERT INTO costs (id, group_id, category, amount, paid, note) VALUES (1, 1, 'Animal purchase', 290000, 0, 'Cow — Ch. Barkat Ali')`,
  `INSERT INTO costs (id, group_id, category, amount, paid, note) VALUES (2, 1, 'Qasai fee', 15000, 0, 'Ustad Ramzan')`,
  `INSERT INTO costs (id, group_id, category, amount, paid, note) VALUES (3, 1, 'Transport', 5000, 0, 'Mandi to home')`,
  `INSERT INTO costs (id, group_id, category, amount, paid, note) VALUES (4, 1, 'Feed', 5000, 0, 'Feed until Eid')`,
  `INSERT INTO costs (id, group_id, category, amount, paid, note) VALUES (5, 2, 'Animal purchase', 285000, 0, 'Cow — Malik Ashfaq')`,
  `INSERT INTO costs (id, group_id, category, amount, paid, note) VALUES (6, 2, 'Qasai fee', 12000, 0, 'Ustad Bashir')`,
  `INSERT INTO costs (id, group_id, category, amount, paid, note) VALUES (7, 2, 'Transport', 4000, 0, 'Mandi to home')`,
  `INSERT INTO costs (id, group_id, category, amount, paid, note) VALUES (8, 2, 'Feed', 5000, 0, 'Feed until Eid')`,
  `INSERT INTO costs (id, group_id, category, amount, paid, note) VALUES (9, 3, 'Animal purchase', 295000, 0, 'Cow — Haji Kareem')`,
  `INSERT INTO costs (id, group_id, category, amount, paid, note) VALUES (10, 3, 'Qasai fee', 15000, 0, 'Ustad Ramzan')`,
  `INSERT INTO costs (id, group_id, category, amount, paid, note) VALUES (11, 3, 'Transport', 4000, 0, 'Mandi to home')`,
  `INSERT INTO costs (id, group_id, category, amount, paid, note) VALUES (12, 3, 'Feed', 5000, 0, 'Feed until Eid')`,
  `INSERT INTO costs (id, group_id, category, amount, paid, note) VALUES (13, 4, 'Animal purchase', 35000, 0, 'Goat — Sardar Nawaz')`,
  `INSERT INTO costs (id, group_id, category, amount, paid, note) VALUES (14, 4, 'Qasai fee', 8000, 0, 'Ustad Bashir')`,
  // Slaughter slots: Day 1 = 2027-06-17, Day 2 = 2027-06-18
  `INSERT INTO slots (id, group_id, qasai_id, slot_date, slot_day, slot_time, location, status) VALUES (1, 1, 1, '2027-06-17', 'Day 1', '07:00', 'Al-Rehman house, Multan', 'Scheduled')`,
  `INSERT INTO slots (id, group_id, qasai_id, slot_date, slot_day, slot_time, location, status) VALUES (2, 2, 2, '2027-06-17', 'Day 1', '09:30', 'Green Town ground, Multan', 'Scheduled')`,
  `INSERT INTO slots (id, group_id, qasai_id, slot_date, slot_day, slot_time, location, status) VALUES (3, 3, 1, '2027-06-17', 'Day 1', '11:00', 'Iqbal Street, Multan', 'Done')`,
  `INSERT INTO slots (id, group_id, qasai_id, slot_date, slot_day, slot_time, location, status) VALUES (4, 4, 2, '2027-06-18', 'Day 2', '07:00', 'Haji Abdul Rehman house, Multan', 'Scheduled')`,
  // Meat: g3 — total 168 kg; members 147 kg (21 kg/share); charity 21 kg
  `INSERT INTO meat (id, group_id, total_weight_kg, member_kg, charity_kg, note) VALUES (1, 3, 168, 147, 21, 'Weighed after slaughter, 21 kg per share')`,
  // Meat collection: g3 members collected + signed off
  `INSERT INTO meat_collection (id, group_id, member_id, weight_kg, collected, receiver_name, signed_off, collected_date) VALUES (1, 3, 10, 42, 1, 'Umar Farooq', 1, '2027-06-17')`,
  `INSERT INTO meat_collection (id, group_id, member_id, weight_kg, collected, receiver_name, signed_off, collected_date) VALUES (2, 3, 11, 42, 1, 'Tariq Mehmood', 1, '2027-06-17')`,
  `INSERT INTO meat_collection (id, group_id, member_id, weight_kg, collected, receiver_name, signed_off, collected_date) VALUES (3, 3, 12, 63, 1, 'Nadeem Akhtar', 1, '2027-06-17')`,
  // Charity (third-share): 21 kg to 3 recipients
  `INSERT INTO charity (id, group_id, recipient, weight_kg, kind, dist_date, note) VALUES (1, 3, 'Fatima Bibi (widow, Iqbal Street)', 7, 'Family', '2027-06-17', 'Delivered at home')`,
  `INSERT INTO charity (id, group_id, recipient, weight_kg, kind, dist_date, note) VALUES (2, 3, 'Rashid family (Iqbal Street)', 7, 'Family', '2027-06-17', 'Delivered at home')`,
  `INSERT INTO charity (id, group_id, recipient, weight_kg, kind, dist_date, note) VALUES (3, 3, 'Madrasa Jamia Ashrafia kitchen', 7, 'Madrasa', '2027-06-17', 'Given to the madrasa kitchen')`,
  // Donations (charity ledger): 36,000
  `INSERT INTO donations (id, donor_name, phone, amount, method, donation_date, purpose, note) VALUES (1, 'Haji Abdul Rehman', '03121234567', 15000, 'Cash', '2026-11-18', 'Charity meat for the poor', 'For third-share distribution')`,
  `INSERT INTO donations (id, donor_name, phone, amount, method, donation_date, purpose, note) VALUES (2, 'Anonymous', '', 12000, 'JazzCash', '2026-11-19', 'Charity meat for the poor', '')`,
  `INSERT INTO donations (id, donor_name, phone, amount, method, donation_date, purpose, note) VALUES (3, 'Ahmed Raza', '03051234567', 9000, 'Cash', '2026-11-20', 'Madrasa kitchen meat', 'For Jamia Ashrafia kitchen')`,
  // Madrasa collective (own account): Jamia Ashrafia — 12 donors x 25,000 = 300,000; 2 pooled cows
  `INSERT INTO madrasa (id, name, contact, animals_pooled, meat_kitchen_kg, meat_poor_kg, note) VALUES (1, 'Madrasa Jamia Ashrafia', '0300-9876543', 2, 90, 60, 'Collective qurbani — 2 cows pooled across 12 donors')`,
  `INSERT INTO madrasa_donors (id, madrasa_id, donor_name, phone, amount, receipt_no, donation_date) VALUES (1, 1, 'Haji Muhammad Aslam', '03011111111', 25000, 'M-001', '2026-11-10')`,
  `INSERT INTO madrasa_donors (id, madrasa_id, donor_name, phone, amount, receipt_no, donation_date) VALUES (2, 1, 'Ch. Muhammad Rafiq', '03022222222', 25000, 'M-002', '2026-11-10')`,
  `INSERT INTO madrasa_donors (id, madrasa_id, donor_name, phone, amount, receipt_no, donation_date) VALUES (3, 1, 'Malik Abdul Sattar', '03033333333', 25000, 'M-003', '2026-11-11')`,
  `INSERT INTO madrasa_donors (id, madrasa_id, donor_name, phone, amount, receipt_no, donation_date) VALUES (4, 1, 'Haji Muhammad Yousuf', '03044444444', 25000, 'M-004', '2026-11-11')`,
  `INSERT INTO madrasa_donors (id, madrasa_id, donor_name, phone, amount, receipt_no, donation_date) VALUES (5, 1, 'Seth Muhammad Iqbal', '03055555555', 25000, 'M-005', '2026-11-12')`,
  `INSERT INTO madrasa_donors (id, madrasa_id, donor_name, phone, amount, receipt_no, donation_date) VALUES (6, 1, 'Mian Muhammad Akram', '03066666666', 25000, 'M-006', '2026-11-12')`,
  `INSERT INTO madrasa_donors (id, madrasa_id, donor_name, phone, amount, receipt_no, donation_date) VALUES (7, 1, 'Haji Abdul Ghaffar', '03077777777', 25000, 'M-007', '2026-11-13')`,
  `INSERT INTO madrasa_donors (id, madrasa_id, donor_name, phone, amount, receipt_no, donation_date) VALUES (8, 1, 'Ch. Ghulam Rasool', '03088888888', 25000, 'M-008', '2026-11-13')`,
  `INSERT INTO madrasa_donors (id, madrasa_id, donor_name, phone, amount, receipt_no, donation_date) VALUES (9, 1, 'Muhammad Sharif', '03099999999', 25000, 'M-009', '2026-11-14')`,
  `INSERT INTO madrasa_donors (id, madrasa_id, donor_name, phone, amount, receipt_no, donation_date) VALUES (10, 1, 'Haji Muhammad Boota', '03100000000', 25000, 'M-010', '2026-11-14')`,
  `INSERT INTO madrasa_donors (id, madrasa_id, donor_name, phone, amount, receipt_no, donation_date) VALUES (11, 1, 'Malik Muhammad Nawaz', '03111111111', 25000, 'M-011', '2026-11-15')`,
  `INSERT INTO madrasa_donors (id, madrasa_id, donor_name, phone, amount, receipt_no, donation_date) VALUES (12, 1, 'Ch. Muhammad Hanif', '03122222222', 25000, 'M-012', '2026-11-15')`,
  // Settings
  `INSERT INTO settings (key, value) VALUES ('organiser_name', 'Qurbani Organiser')`,
  `INSERT INTO settings (key, value) VALUES ('organiser_phone', '0300-1234567')`,
  `INSERT INTO settings (key, value) VALUES ('season', 'Eid-ul-Adha 2027')`,
  `INSERT INTO settings (key, value) VALUES ('cow_shares', '7')`,
  `INSERT INTO settings (key, value) VALUES ('goat_shares', '1')`,
  `INSERT INTO settings (key, value) VALUES ('camel_shares', '7')`,
  `INSERT INTO settings (key, value) VALUES ('member_share_ratio', '2/3')`,
  `INSERT INTO settings (key, value) VALUES ('charity_share_ratio', '1/3')`,
  `INSERT INTO settings (key, value) VALUES ('default_qasai_rate_cow', '15000')`,
  `INSERT INTO settings (key, value) VALUES ('default_qasai_rate_goat', '8000')`,
  `INSERT INTO settings (key, value) VALUES ('payment_methods', 'Cash, Bank transfer, JazzCash')`,
  `INSERT INTO settings (key, value) VALUES ('groq_api_key', '')`,
  `INSERT INTO settings (key, value) VALUES ('groq_model', 'openai/gpt-oss-120b')`,
];
