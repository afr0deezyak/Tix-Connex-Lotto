import type { Browser, Page } from "playwright";
import type { UserInfo, LotteryResult, TelechargeLogin } from "./types";
import { classifyEntry, ticketCount, summarizeEntries, historyConfig, openHistory, type EntryResult } from "./telecharge-safety";

/**
 * Login to Telecharge
 * Returns the iframe context if successful
 */
async function loginToTelecharge(
  page: Page,
  login: TelechargeLogin
): Promise<{ success: boolean; iframe: any }> {
  try {
    console.log("🔐 Logging in to Telecharge...");

    // Navigate to the Telecharge rush/lottery page
    await page.goto("https://rush.telecharge.com/", {
      waitUntil: "networkidle",
      timeout: 60000,
    });
    await handleCookieConsent(page);

    // Wait for the iframe to load (the actual content is in an iframe)
    console.log("🔍 Waiting for iframe to load...");
    const iframeSelector = 'iframe#st-window';
    
    // Wait for iframe element to exist
    try {
      await page.waitForSelector(iframeSelector, { timeout: 30000 });
    } catch {
      console.warn("Telecharge login frame unavailable. Check the provider manually; no credentials were submitted.");
      return { success: false, iframe: null };
    }
    
    // Wait a bit for iframe to start loading
    await page.waitForTimeout(2000);

    // Get the iframe element and switch to it
    const iframeElement = await page.locator(iframeSelector).elementHandle();
    if (!iframeElement) {
      console.log("⚠️  Could not find iframe");
      return { success: false, iframe: null };
    }

    const iframe = await iframeElement.contentFrame();
    if (!iframe) {
      console.log("⚠️  Could not access iframe content");
      return { success: false, iframe: null };
    }

    console.log("✅ Iframe frame accessed, waiting for content to load...");
    
    // Wait for iframe content to load
    try {
      await iframe.waitForLoadState("networkidle", { timeout: 30000 });
    } catch {
      // If networkidle times out, try domcontentloaded
      await iframe.waitForLoadState("domcontentloaded", { timeout: 10000 });
    }
    
    await page.waitForTimeout(2000); // Additional wait for dynamic content
    console.log("✅ Iframe content loaded");

    // Click on "SIGN IN" link inside the iframe
    console.log("🔍 Looking for Sign In link in iframe...");
    const signInSelectors = [
      'a:has-text("Sign In")',
      'a#st_sign_in',
      'a[onclick*="st_campaign_login"]',
      'a:has-text("SIGN IN")',
    ];

    let signInClicked = false;
    for (const selector of signInSelectors) {
      try {
        const signInLink = iframe.locator(selector).first();
        const isVisible = await signInLink.isVisible({ timeout: 5000 }).catch(() => false);
        if (isVisible) {
          await signInLink.click();
          console.log("✅ Clicked Sign In link");
          signInClicked = true;
          // Wait for modal to appear
          await page.waitForTimeout(2000);
          break;
        }
      } catch {
        continue;
      }
    }

    if (!signInClicked) {
      console.log("⚠️  Could not find Sign In link in iframe");
      return { success: false, iframe: null };
    }

    // Wait for login modal to be visible in the iframe
    console.log("🔍 Waiting for login modal...");
    const modalSelectors = [
      '#st_login_container',
      '#st_campaign_login_email',
      'input#login_email',
    ];

    let modalVisible = false;
    for (const selector of modalSelectors) {
      try {
        const modal = iframe.locator(selector).first();
        await modal.waitFor({ state: "visible", timeout: 5000 });
        modalVisible = true;
        break;
      } catch {
        continue;
      }
    }

    if (!modalVisible) {
      console.log("⚠️  Login modal did not appear");
      return { success: false, iframe: null };
    }

    await page.waitForTimeout(1000); // Give modal time to fully render

    // Find and fill email field in the modal (inside iframe)
    console.log("🔍 Looking for email field in iframe...");
    const emailField = iframe.locator('input#login_email').first();
    const emailVisible = await emailField.isVisible({ timeout: 5000 }).catch(() => false);
    
    if (!emailVisible) {
      console.log("⚠️  Could not find email field in login modal");
      return { success: false, iframe: null };
    }

    await emailField.fill(login.email);
    console.log("✅ Filled email field");

    // Find and fill password field (inside iframe)
    console.log("🔍 Looking for password field in iframe...");
    const passwordField = iframe.locator('input#password').first();
    const passwordVisible = await passwordField.isVisible({ timeout: 5000 }).catch(() => false);
    
    if (!passwordVisible) {
      console.log("⚠️  Could not find password field in login modal");
      return { success: false, iframe: null };
    }

    await passwordField.fill(login.password);
    console.log("✅ Filled password field");

    // Submit login form - the button has id='get-started-button' and onclick submits the form (inside iframe)
    console.log("🔍 Looking for login submit button in iframe...");
    const submitButton = iframe.locator('#get-started-button').first();
    const submitVisible = await submitButton.isVisible({ timeout: 5000 }).catch(() => false);
    
    if (!submitVisible) {
      console.log("⚠️  Could not find submit button in login modal");
      return { success: false, iframe: null };
    }

    await submitButton.click();
    console.log("✅ Clicked login button");
    
    // Wait for login to process
    await page.waitForTimeout(3000);
    await iframe.waitForLoadState("networkidle", { timeout: 30000 });

    // A closed modal alone is not proof of authentication.
    const modalStillOpen = await iframe.locator('#st_login_container').isVisible().catch(() => true);
    const signedIn = await iframe.getByRole("link", { name: /^(sign out|log out|logout)$/i }).first().isVisible().catch(() => false);
    if (modalStillOpen || !signedIn) {
      console.warn("Telecharge authentication unconfirmed. Verify the account manually; no drawing entry attempted.");
      return { success: false, iframe: null };
    }
    console.log("Successfully logged in to Telecharge");
    return { success: true, iframe };
  } catch (error) {
    console.log(`❌ Error during login: ${error}`);
    return { success: false, iframe: null };
  }
}

/**
 * Handle cookie consent on Telecharge pages
 */
async function handleCookieConsent(page: Page): Promise<void> {
  console.log("🍪 Checking for cookie consent banners...");

  const acceptButtonSelectors = [
    'button:has-text("ACCEPT")',
    'button:has-text("Accept")',
    '[role="button"]:has-text("ACCEPT")',
    'a:has-text("ACCEPT")',
  ];

  for (const selector of acceptButtonSelectors) {
    try {
      const button = page.locator(selector).first();
      const isVisible = await button.isVisible({ timeout: 1000 }).catch(() => false);
      if (isVisible) {
        await button.click({ force: true, timeout: 2000 });
        console.log(`✅ Clicked cookie accept button`);
        await page.waitForTimeout(500);
        return;
      }
    } catch {
      continue;
    }
  }
}

/**
 * Check if lottery is open for a show
 */
async function checkLotteryStatus(page: Page): Promise<{ isOpen: boolean; lotteryUrl?: string }> {
  const pageText = (await page.textContent("body").catch(() => "")) || "";
  const lowerText = pageText.toLowerCase();

  // Check if lottery is closed - look for specific Telecharge closed message
  const isClosed =
    lowerText.includes("we're sorry! no drawings are available at this time") ||
    lowerText.includes("no drawings are available at this time") ||
    lowerText.includes("please check back at midnight for more drawings") ||
    lowerText.includes("lottery is closed") ||
    lowerText.includes("lottery has closed") ||
    lowerText.includes("no longer accepting entries") ||
    lowerText.includes("entries are closed") ||
    lowerText.includes("lottery closed");

  if (isClosed) {
    return { isOpen: false };
  }

  // Look for lottery entry links
  const lotterySelectors = [
    'a[href*="lottery"]',
    'a[href*="enter"]',
    'a:has-text("Enter Lottery")',
    'a:has-text("Lottery")',
    'button:has-text("Enter Lottery")',
  ];

  for (const selector of lotterySelectors) {
    try {
      const elements = await page.locator(selector).all();
      for (const element of elements) {
        const href = await element.getAttribute("href");
        const text = (await element.textContent())?.toLowerCase() || "";
        if (href && ("lottery" in href.toLowerCase() || "enter" in href.toLowerCase())) {
          if ("lottery" in text || "enter" in text) {
            // Resolve relative URLs
            const fullUrl = href.startsWith("http") ? href : new URL(href, page.url()).href;
            return { isOpen: true, lotteryUrl: fullUrl };
          }
        }
      }
    } catch {
      continue;
    }
  }

  // Check page text for open indicators
  const isOpen =
    lowerText.includes("enter lottery") ||
    lowerText.includes("lottery open") ||
    lowerText.includes("enter now");

  return { isOpen: isOpen && !isClosed };
}

/**
 * Fill in the lottery entry form
 */
async function fillLotteryForm(page: Page, userInfo: UserInfo): Promise<boolean> {
  try {
    // Wait for form to be ready
    await page.waitForLoadState("networkidle", { timeout: 30000 });

    // Try to find and fill form fields with multiple selector strategies
    const fieldMappings = [
      {
        name: "firstName",
        selectors: [
          'input[name="firstName"]',
          'input[name="first_name"]',
          'input[id*="firstName"]',
          'input[id*="first_name"]',
          'input[placeholder*="First"]',
        ],
        value: userInfo.firstName,
      },
      {
        name: "lastName",
        selectors: [
          'input[name="lastName"]',
          'input[name="last_name"]',
          'input[id*="lastName"]',
          'input[id*="last_name"]',
          'input[placeholder*="Last"]',
        ],
        value: userInfo.lastName,
      },
      {
        name: "email",
        selectors: [
          'input[name="email"]',
          'input[type="email"]',
          'input[id*="email"]',
          'input[placeholder*="email"]',
        ],
        value: userInfo.email,
      },
      {
        name: "zip",
        selectors: [
          'input[name="zip"]',
          'input[name="zipCode"]',
          'input[id*="zip"]',
          'input[placeholder*="zip"]',
        ],
        value: userInfo.zip,
      },
    ];

    // Fill text fields
    for (const field of fieldMappings) {
      let filled = false;
      for (const selector of field.selectors) {
        try {
          const element = page.locator(selector).first();
          const isVisible = await element.isVisible({ timeout: 2000 }).catch(() => false);
          if (isVisible) {
            await element.fill(field.value);
            filled = true;
            break;
          }
        } catch {
          continue;
        }
      }
      if (!filled) {
        console.log(`⚠️  Could not find ${field.name} field`);
      }
    }

    // Fill number of tickets (select dropdown)
    const ticketSelectors = [
      'select[name="numTickets"]',
      'select[name="tickets"]',
      'select[id*="tickets"]',
    ];
    for (const selector of ticketSelectors) {
      try {
        const select = page.locator(selector).first();
        const isVisible = await select.isVisible({ timeout: 2000 }).catch(() => false);
        if (isVisible) {
          await select.selectOption(userInfo.numberOfTickets);
          break;
        }
      } catch {
        continue;
      }
    }

    // Fill date of birth
    const dob = userInfo.dateOfBirth;
    const dobSelectors = {
      month: [
        'select[name="dobMonth"]',
        'select[name="month"]',
        'select[id*="month"]',
      ],
      day: ['select[name="dobDay"]', 'select[name="day"]', 'select[id*="day"]'],
      year: ['select[name="dobYear"]', 'select[name="year"]', 'select[id*="year"]'],
    };

    for (const [part, selectors] of Object.entries(dobSelectors)) {
      const value = dob[part as keyof typeof dob];
      for (const selector of selectors) {
        try {
          const select = page.locator(selector).first();
          const isVisible = await select.isVisible({ timeout: 2000 }).catch(() => false);
          if (isVisible) {
            await select.selectOption(value);
            break;
          }
        } catch {
          continue;
        }
      }
    }

    return true;
  } catch (error) {
    console.log(`❌ Error filling form: ${error}`);
    return false;
  }
}

/**
 * Submit the lottery form
 */
async function submitForm(page: Page): Promise<boolean> {
  const submitSelectors = [
    'button[type="submit"]',
    'input[type="submit"]',
    'button:has-text("Submit")',
    'button:has-text("Enter")',
    'button:has-text("Submit Entry")',
    '.submit-button',
  ];

  for (const selector of submitSelectors) {
    try {
      const button = page.locator(selector).first();
      const isVisible = await button.isVisible({ timeout: 2000 }).catch(() => false);
      if (isVisible) {
        await button.click();
        await page.waitForTimeout(2000); // Wait for submission
        return true;
      }
    } catch {
      continue;
    }
  }

  return false;
}

/**
 * Navigate to the lottery selection page after login
 */
async function navigateToLotteryPage(iframe: Page): Promise<boolean> {
  try {
    console.log("🔍 Navigating to lottery selection page...");
    
    // Check if we're already on the lottery page
    const currentUrl = iframe.url();
    if (currentUrl.includes("lottery_select")) {
      console.log("✅ Already on lottery selection page");
      return true;
    }

    // Try to navigate to lottery page
    await iframe.goto("https://my.socialtoaster.com/st/lottery_select/?key=BROADWAY&source=iframe", {
      waitUntil: "networkidle",
      timeout: 30000,
    });
    
    await iframe.waitForTimeout(2000);
    console.log("✅ Navigated to lottery selection page");
    return true;
  } catch (error) {
    console.log(`⚠️  Error navigating to lottery page: ${error}`);
    return false;
  }
}

/**
 * Enter a specific lottery by show name
 */
async function enterLotteryForShow(
  iframe: Page,
  showName: string,
  numTickets: string,
  attemptedEvents: Set<string>,
  loginEmail: string,
  history: Awaited<ReturnType<typeof openHistory>>
): Promise<EntryResult> {
  let finish: ((status: EntryResult["status"]) => Promise<void>) | null = null;
  let attempted = false;
  try {
    const candidates = [];
    for (const title of await iframe.locator(".lottery_show_title").all()) {
      if ((await title.textContent() || "").trim().toLowerCase() !== showName.trim().toLowerCase()) continue;
      candidates.push(title.locator("xpath=ancestor::div[contains(concat(' ', normalize-space(@class), ' '), ' lottery_show ')][1]"));
    }
    if (!candidates.length) return { status: "unavailable", message: "No matching drawing: " + showName };
    if (candidates.length !== 1) return { status: "review", message: "Multiple matching drawings; verify manually: " + showName };
    const showElement = candidates[0];
    const button = showElement.locator('a[onclick*="enter_event"]');
    if (await button.count() !== 1) return { status: "review", message: "Drawing identifier unavailable: " + showName };
    const eventId = (await button.getAttribute("onclick") || "").match(/enter_event\((\d+)\)/)?.[1];
    if (!eventId) return { status: "review", message: "Unrecognized drawing identifier: " + showName };
    if (attemptedEvents.has(eventId)) return { status: "review", message: "Duplicate drawing skipped: " + showName };
    attemptedEvents.add(eventId);
    // CSS attribute selector works even when the class starts with a digit.
    const entered = showElement.locator('[class~="' + eventId + '-entered"]').first();
    if (await entered.isVisible()) return { status: "already_entered", message: "Already entered: " + showName };
    if (!(await button.isVisible()) || !(await button.isEnabled())) return { status: "unavailable", message: "Entry unavailable: " + showName };
    const tickets = showElement.locator("#tickets_" + eventId).first();
    if (await tickets.isVisible()) await tickets.selectOption(numTickets);
    // Persist a reservation before clicking; a prior or uncertain attempt is never retried.
    finish = await history.reserve(loginEmail, eventId, showName);
    if (!finish) return { status: "review", message: "Existing private history record; verify manually: " + showName };
    attempted = true;
    await button.click();
    await entered.waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
    const observed = await entered.isVisible().catch(() => false);
    const status = classifyEntry(observed, attempted, false);
    const saveResult = finish;
    finish = null; // Do not retry an ambiguous history write.
    await saveResult(status);
    return { status, message: status + ": " + showName };
  } catch {
    // The reservation remains in place if an error occurs after the click.
    if (finish && attempted) await finish("review").catch(() => {});
    return { status: attempted ? "review" : "failed", message: (attempted ? "Unconfirmed attempt: " : "Pre-entry error: ") + showName };
  }
}

/**
 * Main function to enter Telecharge lottery for shows
 */
export async function telecharge({
  browser,
  userInfo,
  login,
  shows,
}: {
  browser: Browser;
  userInfo: UserInfo;
  login: TelechargeLogin;
  shows: Array<{ name: string; num_tickets?: number }>;
}): Promise<LotteryResult> {
  // Fail closed before contacting the lottery provider if private history is unavailable.
  const history = await openHistory(historyConfig(process.env));
  const page = await browser.newPage();

  try {
    // Login first - returns iframe context
    const loginResult = await loginToTelecharge(page, login);
    if (!loginResult.success) {
      return {
        success: false,
        message: "Failed to login to Telecharge",
        reason: "failed",
      };
    }

    const iframe = loginResult.iframe;
    if (!iframe) {
      return {
        success: false,
        message: "Could not access iframe after login",
        reason: "failed",
      };
    }

    // Wait for iframe to be ready after login
    await iframe.waitForLoadState("networkidle", { timeout: 30000 });
    await page.waitForTimeout(2000);

    // Navigate to lottery selection page
    const navigated = await navigateToLotteryPage(iframe);
    if (!navigated) {
      return {
        success: false,
        message: "Could not navigate to lottery selection page",
        reason: "failed",
      };
    }

    // Wait for lottery shows to load
    const emptyMessage = iframe.getByText(/no drawings are available at this time|please check back at midnight for more drawings/i).first();
    await iframe.locator(".lottery_show").first().or(emptyMessage).waitFor({ state: "visible", timeout: 30000 });

    // Check if lotteries are available
    const pageText = (await iframe.textContent("body").catch(() => "")) || "";
    const lowerText = pageText.toLowerCase();

    if (
      lowerText.includes("we're sorry! no drawings are available at this time") ||
      lowerText.includes("no drawings are available at this time") ||
      lowerText.includes("please check back at midnight for more drawings")
    ) {
      console.log("ℹ️  No lotteries available at this time");
      return {
        success: false,
        message: "No lotteries available at this time",
        reason: "closed",
      };
    }

    // Filter shows - skip shows with num_tickets: 0
    const showsToEnter = shows.filter((show) => {
      return Number(ticketCount(show.num_tickets, userInfo.numberOfTickets)) > 0;
    });

    if (showsToEnter.length === 0) {
      console.log("ℹ️  No shows to enter (all shows have num_tickets: 0)");
      return {
        success: true,
        message: "No shows to enter (all disabled)",
        reason: "submitted",
      };
    }

    console.log(`\n🎯 Entering lotteries for ${showsToEnter.length} show(s) (${shows.length - showsToEnter.length} disabled)`);

    const results: EntryResult[] = [];
    const attemptedEvents = new Set<string>();
    for (const show of showsToEnter) {
      const result = await enterLotteryForShow(iframe, show.name, ticketCount(show.num_tickets, userInfo.numberOfTickets), attemptedEvents, login.email, history);
      results.push(result);
      console.log(result.message);
    }
    const counts = summarizeEntries(results);
    const message = "Telecharge results: " + JSON.stringify(counts);
    if (counts.review || counts.failed) return { success: false, reason: "failed", message };
    if (!counts.confirmed && !counts.already_entered) return { success: false, reason: "closed", message };
    return { success: true, reason: "submitted", message };
  } catch (error) {
    console.log(`❌ Error entering lotteries: ${error}`);
    return {
      success: false,
      message: `Error: ${error}`,
      reason: "error",
    };
  } finally {
    await page.close();
  }
}
