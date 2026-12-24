/**
 * Sets one new password on every existing portal login (admin, staff, accounts,
 * principal and students). You type the password; it is not stored anywhere.
 *
 *   npm run demo:passwords
 *   npm run demo:passwords -- students   (student logins only)
 */
import readline from "node:readline/promises";
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env");
  process.exit(1);
}
const supabase = createClient(url, key, { auth: { persistSession: false } });

const { data, error } = await supabase.auth.admin.listUsers();
if (error) throw error;
const studentsOnly = process.argv.includes("students");
const users = data.users.filter((u) =>
  studentsOnly ? u.app_metadata?.role === "STUDENT" : u.app_metadata?.role
);
console.log("Logins that will get the new password:");
for (const u of users) console.log(`  ${u.app_metadata.role.padEnd(10)} ${u.email}`);

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const password = await rl.question("\nNew password (at least 8 characters, blank to cancel): ");
rl.close();
if (!password) {
  console.log("Cancelled. Nothing was changed.");
} else if (password.length < 8) {
  console.log("Too short. Nothing was changed.");
  process.exitCode = 1;
} else {
  for (const u of users) {
    const { error: updateError } = await supabase.auth.admin.updateUserById(u.id, { password });
    console.log(updateError ? `FAILED  ${u.email}: ${updateError.message}` : `Updated ${u.email}`);
    if (updateError) process.exitCode = 1;
  }
}
