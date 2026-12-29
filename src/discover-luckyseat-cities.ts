import { chromium } from "playwright";
import { writeFileSync } from "fs";

async function discoverAllCities() {
  const browser = await chromium.launch({
    headless: true,
  });

  try {
    const page = await browser.newPage();

    await page.goto(
      "https://linktr.ee/luckyseattickets",
      { waitUntil: "domcontentloaded" }
    );

    await page.waitForSelector(
      'a[href*="luckyseat.com"][href*="/shows/"]'
    );

    const links = await page.locator(
      'a[href*="luckyseat.com"][href*="/shows/"]'
    ).evaluateAll(elements =>
      elements.map(element => ({
        title: element.textContent?.trim() || "",
        url: (element as HTMLAnchorElement).href
      }))
    );

    const shows = links.map(link => {
      const parts = link.title.split(" - ");

      return {
        name: parts.slice(0, -1).join(" - ")
          || link.title,
        city: parts.length > 1
          ? parts[parts.length - 1]
          : "Unknown",
        url: link.url
      };
    });

    const uniqueShows = [
      ...new Map(
        shows.map(show => [show.url, show])
      ).values()
    ];

    if (uniqueShows.length === 0) {
      throw new Error("No shows found.");
    }

    console.table(uniqueShows);

    writeFileSync(
      "luckyseat/discoveredShows.json",
      JSON.stringify(uniqueShows, null, 2)
    );

  } finally {
    await browser.close();
  }
}

discoverAllCities().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
