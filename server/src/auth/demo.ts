import { withTransaction, type Db } from "../db/pool.js";
import { profileInput, saveProfile } from "../profile/profile.js";
import { hashPassword } from "./passwords.js";

/** Public on purpose: these accounts are for anyone trying Twiggy, and are listed in the README. */
export const DEMO_PASSWORD = "twiggy-demo-2026";
export const DEMO_ACCOUNTS = [
  {
    email: "veg@demo.twiggy.example",
    profile: { name: "Vegetarian demo", address: "12 Demo Street", city: "Pune", diet: "veg", allergens: ["peanut"], defaultBudget: 500 },
  },
  {
    email: "nonveg@demo.twiggy.example",
    profile: { name: "Non-veg demo", address: "12 Demo Street", city: "Mumbai", diet: "nonveg", allergens: [], defaultBudget: 1000 },
  },
];

/** Creates the demo accounts, or puts their password and profile back. Runs on every start. Orders are kept. */
export async function loadDemoAccounts(db: Db): Promise<void> {
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  await withTransaction(db, async (tx) => {
    for (const { email, profile } of DEMO_ACCOUNTS) {
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO users (email, password_hash) VALUES ($1, $2)
         ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash RETURNING id`,
        [email, passwordHash],
      );
      await saveProfile(tx, rows[0]!.id, profileInput.parse(profile));
    }
  });
}
