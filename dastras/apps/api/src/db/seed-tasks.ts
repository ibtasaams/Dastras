/**
 * ~40 realistic OPEN demo tasks around Islamabad / Rawalpindi / Lahore (Phase 3 seed),
 * English + some Roman Urdu titles. Deterministic ids make the seed idempotent.
 */
import { sql, type Kysely } from 'kysely';
import { findArea, rupees } from '@dastras/shared';
import type { Database } from './types';
import { seedOpenTasks } from '../core/state/seed-tasks';

type Spec = [
  title: string,
  details: string,
  category: string,
  area: string | null, // null = online
  budget: number, // whole rupees
  dueInDays: number | null, // null = flexible
  time?: 'morning' | 'midday' | 'afternoon' | 'evening',
];

export const DEMO_TASKS: Spec[] = [
  [
    'Fix leaking kitchen tap',
    'The kitchen mixer tap drips constantly and the cabinet below is getting wet. Probably needs a new washer or cartridge.',
    'tap-leak-repair',
    'G-11',
    2500,
    2,
    'morning',
  ],
  [
    'Install 3 ceiling fans in new flat',
    'Three new ceiling fans (already bought) need to be installed in bedrooms. Hooks are in place, wiring needs connecting.',
    'fan-installation',
    'F-10',
    3500,
    4,
    'afternoon',
  ],
  [
    'Nalka theek karna hai bathroom mein',
    'Bathroom ka nalka leak kar raha hai aur shower ka pressure bhi kam hai. Kisi achay plumber ki zaroorat hai.',
    'tap-leak-repair',
    'I-8',
    1800,
    1,
    'evening',
  ],
  [
    'Deep clean 2-bed apartment before moving in',
    'Empty 2-bed apartment, two bathrooms and kitchen. Needs full deep cleaning including windows and kitchen cabinets.',
    'deep-cleaning',
    'E-11',
    9000,
    5,
    'morning',
  ],
  [
    'AC service for 2 split units',
    'Two 1.5 ton split ACs need servicing before summer: wash indoor and outdoor units, check gas pressure.',
    'ac-service',
    'G-9',
    5000,
    3,
    'midday',
  ],
  [
    'UPS battery replacement and wiring check',
    'UPS beeps and runs only 20 minutes. Need someone to check the battery and the wiring to the house circuit.',
    'ups-inverter',
    'H-12',
    3000,
    2,
  ],
  [
    'Assemble IKEA-style wardrobe and bed',
    'One flat-pack wardrobe (3 doors) and one double bed frame need assembly. All parts and instructions are here.',
    'furniture-assembly',
    'F-7',
    4000,
    6,
    'afternoon',
  ],
  [
    'Shift household items from G-13 to I-10',
    '2-bedroom house shifting: fridge, washing machine, 2 beds, sofa and about 30 boxes. Need loader pickup + 3 helpers.',
    'house-shifting',
    'G-13',
    22000,
    7,
    'morning',
  ],
  [
    'Paint living room and dining area',
    'Living + dining area, roughly 600 sq ft of walls. Paint is not bought yet, quote should include labour only.',
    'room-painting',
    'DHA Phase 2',
    18000,
    10,
  ],
  [
    'Math tutor for O Level student',
    'Need a math tutor for an O Level student (Year 10), 3 evenings a week for one month, at home in F-11.',
    'school-tutoring',
    'F-11',
    15000,
    null,
    'evening',
  ],
  [
    'Quran teacher for two kids at home',
    'Looking for a qualified teacher for Nazra for two children (7 and 9), five days a week, 45 minutes each.',
    'quran-teaching',
    'G-10',
    8000,
    null,
    'afternoon',
  ],
  [
    'Bridal makeup for barat on Saturday',
    'Bridal makeup and hairstyling for barat event, at home in Bahria Town. Please share previous work in your offer message.',
    'bridal-makeup',
    'Bahria Town',
    35000,
    9,
    'midday',
  ],
  [
    'Mehndi design for 6 guests',
    'Arabic style mehndi for the bride’s sister and 5 cousins for a mayun function.',
    'mehndi',
    'Satellite Town',
    6000,
    5,
    'evening',
  ],
  [
    'Water tank cleaning (roof tank 1000 gallon)',
    'Roof water tank has not been cleaned for a year. Need full drain, scrub and disinfect.',
    'water-tank-cleaning',
    'Chaklala Scheme 3',
    3500,
    3,
  ],
  [
    'Sofa and carpet shampoo',
    '7-seater sofa set and one large carpet (10x12 ft) need shampoo cleaning at home.',
    'sofa-carpet-cleaning',
    'Saddar',
    5500,
    4,
  ],
  [
    'Geyser not heating, gas geyser repair',
    'Gas geyser pilot lights but water stays cold. Need someone experienced with gas geysers.',
    'bathroom-fittings',
    'G-8',
    2500,
    1,
    'morning',
  ],
  [
    'Wall mount 55 inch TV',
    'Mount a 55" TV on a brick wall with the bracket provided and hide cables if possible.',
    'wall-mounting',
    'Blue Area',
    2000,
    2,
    'evening',
  ],
  [
    'Door lock change and 2 new keys',
    'Main door lock is jammed. Replace with a new lock (I will buy it) and cut two spare keys.',
    'door-lock-repair',
    'F-6',
    1500,
    1,
  ],
  [
    'Kitchen cabinet doors repair',
    'Three kitchen cabinet doors are hanging loose, hinges need replacing and one door is cracked.',
    'furniture-repair',
    'I-10',
    3000,
    5,
  ],
  [
    'Build a custom bookshelf in study',
    'Wall-to-wall bookshelf in the study, about 8 ft wide and 7 ft high, sheesham or good quality ply.',
    'custom-woodwork',
    'F-8',
    45000,
    21,
  ],
  [
    'Pick up groceries from Jinnah Super',
    'Pick up a list of groceries (about 15 items) from a store in Jinnah Super and deliver to G-6.',
    'grocery-pickup',
    'G-6',
    800,
    0,
    'evening',
  ],
  [
    'Deliver documents from Blue Area to Rawalpindi Saddar',
    'One envelope of documents to be delivered the same day, signature needed on delivery.',
    'document-delivery',
    'Blue Area',
    900,
    0,
  ],
  [
    'Logo design for home bakery',
    'Need a simple logo for a home bakery called “Meethi Dastarkhwan”, Urdu + English wordmark.',
    'graphic-design',
    null,
    6000,
    7,
  ],
  [
    'WordPress website for clinic',
    'Five-page WordPress site for a dental clinic: home, services, doctors, appointments form, contact. Hosting is ready.',
    'web-development',
    null,
    60000,
    20,
  ],
  [
    'Data entry: 500 product listings into Excel',
    'Copy 500 products (name, size, price) from PDFs into an Excel sheet. Accuracy matters.',
    'data-entry',
    null,
    5000,
    5,
  ],
  [
    'Laptop slow, needs cleanup and SSD install',
    'Laptop takes 5 minutes to start. I have bought an SSD; need it installed, Windows moved over and the fan cleaned.',
    'computer-repair',
    'G-11',
    3000,
    3,
  ],
  [
    'Switch board sparking in bedroom',
    'One switch board sparks when the AC is switched on. Need an electrician to check and replace it safely.',
    'wiring-repair',
    'H-13',
    2000,
    1,
    'morning',
  ],
  [
    'Pankhay ki awaz aur speed kam',
    'Do ceiling fans awaz kar rahe hain aur speed bhi kam hai. Capacitor ya bearing check karna hai.',
    'fan-installation',
    'G-11',
    1500,
    2,
  ],
  [
    'AC installation for new 1 ton inverter',
    'New 1 ton inverter AC needs installation on the second floor, about 12 ft of copper pipe.',
    'ac-installation',
    'F-10',
    6500,
    3,
    'midday',
  ],
  [
    'AC gas refill and leak check',
    'AC runs but does not cool. Probably a gas leak. Need leak check and refill.',
    'ac-gas-refill',
    'Johar Town',
    5500,
    2,
  ],
  [
    'House cleaning every Saturday',
    'Regular cleaning for a 3-bed house on Saturdays: dusting, mopping, bathrooms and kitchen. Quote for the first visit.',
    'house-cleaning',
    'Gulberg',
    3000,
    4,
    'morning',
  ],
  [
    'Loading labour for a truck, 2 hours',
    'Need 3 helpers for 2 hours to load furniture into a truck. No driving needed.',
    'loading-labour',
    'Satellite Town',
    3000,
    2,
    'morning',
  ],
  [
    'Move a fridge and washing machine upstairs',
    'Two heavy appliances need moving from the ground floor to the first floor. Narrow staircase.',
    'furniture-moving',
    'G-9',
    2500,
    1,
    'afternoon',
  ],
  [
    'Touch-up paint after leakage repair',
    'One bedroom wall has damp marks after a pipe leak repair. Needs scraping, putty and two coats of paint.',
    'touch-up',
    'I-8',
    4000,
    6,
  ],
  [
    'Exterior paint for 10 marla house front',
    'Front elevation of a 10 marla house needs weather shield paint. Scaffolding needed.',
    'exterior-painting',
    'DHA Phase 2',
    70000,
    25,
  ],
  [
    'Bathroom fittings: new commode and basin',
    'Remove the old commode and basin and install new ones (already purchased).',
    'bathroom-fittings',
    'E-11',
    6000,
    5,
  ],
  [
    'Water pump motor not starting',
    'Water pump motor hums but does not start. Need repair or capacitor change.',
    'water-pump',
    'G-13',
    2500,
    1,
  ],
  [
    'Salon at home: facial and haircut',
    'Facial and haircut for two people at home in F-7 on Sunday afternoon.',
    'salon-at-home',
    'F-7',
    5000,
    3,
    'afternoon',
  ],
  [
    'Exam prep: FSc physics crash course',
    'Two weeks of FSc Part 2 physics revision before board exams, 1.5 hours daily.',
    'exam-prep',
    'Clifton',
    12000,
    null,
    'evening',
  ],
  [
    'Parcel delivery within Lahore today',
    'Small parcel (2 kg) from DHA Lahore to Johar Town, same day.',
    'parcel-delivery',
    'DHA Lahore',
    700,
    0,
  ],
  [
    'Pipe leakage under kitchen sink',
    'Water drips from the pipe under the kitchen sink; the joint may need resealing or a new trap.',
    'pipe-fitting',
    'F-6',
    1500,
    1,
  ],
  [
    'DB board breaker keeps tripping',
    'The main breaker trips whenever the iron and kettle run together. Need load check and DB board fix.',
    'db-board',
    'Gulshan-e-Iqbal',
    4000,
    2,
  ],
];

const CUSTOMER_KEYS = ['ayesha', 'hamza', 'sana', 'fatima'];

/** Fixed UUIDs so re-running the seed never duplicates tasks. */
const taskId = (i: number) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`;

function addDays(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export async function seedDemoTasks(
  db: Kysely<Database>,
  users: Map<string, string>,
  categories: Map<string, string>,
): Promise<number> {
  const now = Date.now();
  const rows = DEMO_TASKS.map(([title, details, cat, areaName, budget, dueIn, time], i) => {
    const area = areaName ? findArea(areaName) : null;
    if (areaName && !area) throw new Error(`Unknown area ${areaName}`);
    const ownerId = users.get(CUSTOMER_KEYS[i % CUSTOMER_KEYS.length]!);
    const categoryId = categories.get(cat);
    if (!ownerId || !categoryId)
      throw new Error(`Seed task ${i}: missing owner or category ${cat}`);
    // Spread pins a little inside the sector so the map doesn't stack them.
    const jitter = (n: number) => (((i * 7919 + n * 104729) % 1000) / 1000 - 0.5) * 0.012;
    const due = dueIn === null ? addDays(30) : addDays(dueIn);
    const postedAt = new Date(now - (i * 47 + 5) * 60_000); // newest first, minutes apart
    const expires = new Date(`${addDaysFrom(due, 7)}T23:59:59+05:00`);
    return {
      id: taskId(i),
      owner_id: ownerId,
      category_id: categoryId,
      title,
      details,
      date_type: dueIn === null ? ('flexible' as const) : ('before' as const),
      due_date: due,
      time_of_day: time ?? null,
      is_online: !area,
      area_text: area ? `${area.name}, ${area.city}` : null,
      city: area?.city ?? null,
      address_text: area
        ? `House ${(i % 40) + 3}, Street ${(i % 12) + 1}, ${area.name}, ${area.city}`
        : null,
      geo: area
        ? sql`ST_SetSRID(ST_MakePoint(${area.lng + jitter(1)}, ${area.lat + jitter(2)}), 4326)::geography`
        : null,
      budget: rupees(budget),
      posted_at: postedAt,
      expires_at: expires,
    };
  });
  return seedOpenTasks(db, rows as never);
}

function addDaysFrom(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
