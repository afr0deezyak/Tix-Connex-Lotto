import { expect, test } from "@jest/globals";
import { classifyEntry, ticketCount, summarizeEntries, historyKey, historyConfig, openHistory } from "../src/telecharge-safety";

test("confirmed, already entered, unavailable and uncertain are distinct", () => {
  expect(classifyEntry(true, true, false)).toBe("confirmed");
  expect(classifyEntry(true, false, false)).toBe("already_entered");
  expect(classifyEntry(false, false, false)).toBe("unavailable");
  expect(classifyEntry(false, true, false)).toBe("review");
  expect(classifyEntry(false, true, true)).toBe("failed");
  expect(classifyEntry(true, true, true)).toBe("review");
});
test("honor entrant ticket limit and reject invalid counts", () => {
  expect(ticketCount(2, "1")).toBe("1");
  expect(ticketCount(0, "2")).toBe("0");
  expect(ticketCount(undefined, "2")).toBe("2");
  expect(() => ticketCount(3, "2")).toThrow();
});
test("count distinct outcomes", () => {
  expect(summarizeEntries([{status:"confirmed",message:"ok"},{status:"review",message:"unclear"}])).toEqual({confirmed:1,already_entered:0,unavailable:0,review:1,failed:0});
});
test("history identity is stable across case and isolated by account and drawing", () => {
  expect(historyKey("A@example.invalid", "1", "mock")).toBe(historyKey(" a@example.invalid ", "1", "mock"));
  expect(historyKey("A@example.invalid", "1", "mock")).not.toBe(historyKey("b@example.invalid", "1", "mock"));
  expect(historyKey("A@example.invalid", "1", "mock")).not.toBe(historyKey("A@example.invalid", "2", "mock"));
  expect(() => historyConfig({})).toThrow();
});
const cfg = { repo:"owner/private", token:"mock", key:"mock" };
test("reject public history before any reservation", async () => {
  const fetcher = (async () => new Response(JSON.stringify({private:false}), {status:200})) as typeof fetch;
  await expect(openHistory(cfg, fetcher)).rejects.toThrow("Private history unavailable");
});
test("reserve only once, persist result, do not retry existing reservation", async () => {
  let saved = false;
  let writes = 0;
  const fetcher = (async (url:any, options:any = {}) => {
    if (!String(url).includes("/contents/")) return new Response(JSON.stringify({private:true}),{status:200});
    if (options.method === "PUT") {
      writes++;
      const previous = saved;
      saved = true;
      return new Response(JSON.stringify({content:{sha:"mock-sha"}}),{status:previous ? 200 : 201});
    }
    return new Response("{}",{status:saved ? 200 : 404});
  }) as typeof fetch;
  const h = await openHistory(cfg, fetcher);
  const finish = await h.reserve("someone@example.invalid","123","Mock");
  expect(finish).not.toBeNull();
  await finish!("review");
  expect(await h.reserve("someone@example.invalid","123","Mock")).toBeNull();
  expect(writes).toBe(2);
});
test("ambiguous reservation failure stops before entry", async () => {
  const fetcher = (async (url:any, options:any = {}) => {
    if (!String(url).includes("/contents/")) return new Response(JSON.stringify({private:true}),{status:200});
    return new Response("{}",{status:options.method === "PUT" ? 409 : 404});
  }) as typeof fetch;
  const h = await openHistory(cfg, fetcher);
  await expect(h.reserve("someone@example.invalid","123","Mock")).rejects.toThrow("Reservation failed");
});
