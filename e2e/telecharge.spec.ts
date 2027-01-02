import { test, chromium } from "@playwright/test";
import { readFileSync } from "fs";
import { join } from "path";
import { getUserInfo, getTelechargeLogin } from "../src/get-user-info";
import { telecharge } from "../src/telecharge";
import { ticketCount, historyConfig } from "../src/telecharge-safety";


interface ShowConfig {
  name: string;
  url?: string; // URL is optional now since we don't navigate to individual show pages
  num_tickets?: number;
}

// Load shows from JSON file
function loadShows(): ShowConfig[] {
  try {
    const showsPath = join(__dirname, "../telecharge/showsToEnter.json");
    const showsData = JSON.parse(readFileSync(showsPath, "utf-8"));
    if (!Array.isArray(showsData)) {
      throw new Error("showsToEnter.json must contain a JSON array");
    }
    for (const show of showsData) {
      if (!show || typeof show.name !== "string" || !show.name.trim() || (show.num_tickets !== undefined && ![0, 1, 2].includes(show.num_tickets))) throw new Error("Invalid show name or ticket quantity");
    }
    return showsData;
  } catch (error) {
    throw new Error(`Invalid Telecharge show configuration: ${error}`);
  }
}

// Filter shows based on SHOWS environment variable
function filterShows(shows: ShowConfig[]): ShowConfig[] {
  const showsFilter = process.env.SHOWS;
  if (!showsFilter) {
    return shows;
  }

  const filterTerms = showsFilter.split(",").map((term) => term.trim().toLowerCase());

  return shows.filter((show) => {
    const showName = show.name.toLowerCase();
    const urlLower = (show.url ?? "").toLowerCase();

    return filterTerms.some((term) => {
      return showName.includes(term) || urlLower.includes(term);
    });
  });
}

const allShows = loadShows();
const shows = filterShows(allShows);

if (shows.length === 0) {
  console.warn("⚠️  No shows to enter. Check telecharge/showsToEnter.json");
  if (allShows.length > 0) {
    console.warn("Available shows:");
    allShows.forEach((show) => {
      console.warn(`   - ${show.name} (${show.url})`);
    });
  }
}

// Run a single test that enters all lotteries at once
test("Enter all Telecharge lotteries", async ({}, testInfo) => {
  let userInfo: ReturnType<typeof getUserInfo>;
  let login: ReturnType<typeof getTelechargeLogin>;
  try {
    userInfo = getUserInfo(process.env);
    login = getTelechargeLogin(process.env);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(userInfo.email) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(login.email)) throw new Error("Invalid email");
    const { year, month, day } = userInfo.dateOfBirth;
    const dob = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
    if (dob.getUTCFullYear() !== Number(year) || dob.getUTCMonth() !== Number(month) - 1 || dob.getUTCDate() !== Number(day) || dob >= new Date()) throw new Error("Invalid birth date");
  } catch {
    throw new Error("Entrant configuration invalid; check environment-specific secret values.");
  }
  
  // Filter shows - only include those with num_tickets > 0
  const enabledShows = shows.filter((show) => {
    const numTickets = Number(ticketCount(show.num_tickets, userInfo.numberOfTickets));
    return numTickets > 0;
  });
  
  const disabledShows = shows.filter((show) => {
    const numTickets = Number(ticketCount(show.num_tickets, userInfo.numberOfTickets));
    return numTickets === 0;
  });

  console.log(`\n🎭 Starting Telecharge lottery entry`);
  console.log(`   Total shows in config: ${shows.length}`);
  console.log(`   Enabled (will enter): ${enabledShows.length}`);
  if (disabledShows.length > 0) {
    console.log(`   Disabled (num_tickets: 0): ${disabledShows.length}`);
    disabledShows.forEach((show) => {
      console.log(`      - ${show.name}`);
    });
  }

  if (enabledShows.length === 0) {
    console.log("⚠️  No shows enabled. Set num_tickets > 0 to enter lotteries.");
    return;
  }

  if (process.env.TC_DRY_RUN !== "false" || process.env.TC_LIVE_ENABLED !== "true") {
    console.log("DRY RUN: entrant fields and show configuration validated; no provider contact or entry attempted.");
    return;
  }
  historyConfig(process.env);
  const browser = await chromium.launch({
    headless: process.env.CI ? true : false,
  });

  try {
    // Prepare shows list (only name and num_tickets are needed)
    const showsToEnter = enabledShows.map((show) => ({
      name: show.name,
      num_tickets: show.num_tickets,
    }));

    const result = await telecharge({ browser, userInfo, login, shows: showsToEnter });

    if (result.success) {
      console.log(`✅ ${result.message}`);
    } else if (result.reason === "closed") {
      console.log(`ℹ️  ${result.message}`);
    } else {
      console.error(`❌ ${result.message}`);
      throw new Error("Telecharge has failed or unconfirmed entries; review the run log before retrying.");
    }

    // Keep browser open for a bit to see the result (unless in CI or KEEP_BROWSER_OPEN is not set)
    if (!process.env.CI && !process.env.KEEP_BROWSER_OPEN) {
      console.log("⏳ Keeping browser open for 5 seconds to view results...");
      await new Promise((resolve) => setTimeout(resolve, 5000));
    } else if (process.env.KEEP_BROWSER_OPEN === "true") {
      console.log("🔍 Browser will stay open. Press Ctrl+C to close.");
      // Keep browser open indefinitely
      await new Promise(() => {});
    }
  } finally {
    if (browser) {
      await browser.close();
    }
  }
});
