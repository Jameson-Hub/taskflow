import { devices, expect, test, type Page } from "@playwright/test";

// Every run signs up fresh people, so runs don't depend on each other or on leftover data.
const unique = () => `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
const PASSWORD = "e2e long password";

/** The name, email and password fields shared by sign-up and joining. */
async function fillNewAccount(page: Page, name: string, email: string) {
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
}

async function newTask(page: Page, title: string) {
  await page.getByRole("button", { name: "+ New task" }).click();
  await page.getByLabel("Title").fill(title);
  await page.getByRole("button", { name: "Create task" }).click();
}

async function signUp(page: Page, workspace: string) {
  const email = `e2e-${unique()}@example.com`;
  await page.goto("/");
  await page.getByRole("tab", { name: "Create account" }).click();
  await fillNewAccount(page, "E2E Admin", email);
  await page.getByLabel("Workspace name").fill(workspace);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Your board is empty")).toBeVisible();
  return email;
}

test("the demo opens on a populated board, and the dashboard counts it", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Manager/ }).click();
  // Locally the demo may have been edited since the nightly reset, so check it's there rather than exact cards.
  await expect(page.getByText("Demo workspace", { exact: true })).toBeVisible();
  await expect(page.locator(".card").first()).toBeVisible();

  await page.getByRole("link", { name: "Dashboard" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await expect(page.getByText("Open", { exact: true })).toBeVisible();
});

test("a new account gets its own empty board, and can add a task and finish it", async ({ page }) => {
  await signUp(page, `E2E ${unique()}`);

  await page.getByRole("button", { name: "+ New task" }).click();
  await page.getByLabel("Title").fill("Write the e2e tests");
  await page.getByLabel("Add a label").fill("testing");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Create task" }).click();
  const todo = page.getByRole("region", { name: "To do" });
  await expect(todo.getByText("Write the e2e tests")).toBeVisible();
  await expect(todo.getByText("testing")).toBeVisible();

  await todo.getByText("Write the e2e tests").click();
  await page.getByLabel("Add a checklist item").fill("Cover checklists");
  await page.keyboard.press("Enter");
  await page.getByLabel("Add a checklist item").fill("Run them in CI");
  await page.keyboard.press("Enter");
  await page.getByRole("checkbox", { name: "Cover checklists" }).check();
  await page.getByLabel("Status").selectOption("done");
  await page.getByRole("button", { name: "Save changes" }).click();
  const done = page.getByRole("region", { name: "Done" });
  await expect(done.getByText("Write the e2e tests")).toBeVisible();
  await expect(done.getByText("☑ 1/2")).toBeVisible();
});

test("an invite link brings in a member, who can only view others' tasks, and the admin can change their role", async ({ page, browser }) => {
  const workspace = `Invite ${unique()}`;
  await signUp(page, workspace);
  await page.getByRole("link", { name: "Team" }).click();
  await page.getByRole("button", { name: "Create invite link" }).click();
  const link = await page.getByLabel("Invite link").inputValue();

  // Opening it while signed in asks before doing anything; staying signed in goes back to the app.
  await page.goto(link);
  await expect(page.getByText("This is an invite link, but you're signed in")).toBeVisible();
  await page.getByRole("button", { name: "Stay signed in" }).click();
  await expect(page.getByRole("link", { name: "Board", exact: true })).toBeVisible();

  // A page in a fresh browser profile: the person invited isn't signed in.
  const joiner = await browser.newPage();
  await joiner.goto(link);
  await expect(joiner.getByText(`Join ${workspace} as Member`)).toBeVisible();
  await fillNewAccount(joiner, "E2E Joiner", `joiner-${unique()}@example.com`);
  await joiner.getByRole("button", { name: "Join workspace" }).click();
  await expect(joiner.getByText(workspace)).toBeVisible();
  await expect(joiner.getByText("Member", { exact: true })).toBeVisible();
  await expect(joiner.getByRole("link", { name: "Team" })).toHaveCount(0);

  // Then the admin changes their role. Folded in here to stay under the sign-up rate limit.
  await page.getByRole("link", { name: "Board", exact: true }).click();
  // A task the member will only be able to view: someone else's, with a label and a checklist.
  await page.getByRole("button", { name: "+ New task" }).click();
  await page.getByLabel("Title").fill("Admin's task");
  await page.getByLabel("Add a label").fill("ops");
  await page.keyboard.press("Enter");
  await page.getByLabel("Add a checklist item").fill("Check the logs");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Create task" }).click();

  await joiner.reload();
  // View-only shows the label and checklist, without controls that do nothing.
  await joiner.getByText("Admin's task").click();
  const viewing = joiner.getByRole("dialog");
  await expect(viewing.locator(".label-chip", { hasText: "ops" })).toBeVisible();
  await expect(viewing.getByText("Check the logs")).toBeVisible();
  await expect(viewing.getByRole("button", { name: /^Remove/ })).toHaveCount(0);
  await expect(viewing.getByLabel("Add a label")).toHaveCount(0);
  await expect(viewing.getByLabel("Add a checklist item")).toHaveCount(0);
  await joiner.keyboard.press("Escape");

  // Each change sticks, and the person's own screen follows it: only admins get the Team page.
  // The team list loads at sign-in, so a reload picks up the person who just joined.
  await page.getByRole("link", { name: "Team" }).click();
  await page.reload();
  for (const [role, label, team] of [
    ["manager", "Manager", 0],
    ["admin", "Admin", 1],
    ["member", "Member", 0],
  ] as const) {
    await page.getByLabel("Role for E2E Joiner").selectOption(role);
    // The select only moves once the save lands, so this waits for it before the member reloads.
    await expect(page.getByLabel("Role for E2E Joiner")).toHaveValue(role);
    await joiner.reload();
    await expect(joiner.locator(".whoami")).toContainText(label);
    await expect(joiner.getByRole("link", { name: "Team" })).toHaveCount(team);
  }
  await page.reload();
  await expect(page.getByLabel("Role for E2E Joiner")).toHaveValue("member");

  // The only admin can't demote themself, and the select goes back.
  await page.getByLabel("Role for E2E Admin").selectOption("member");
  await expect(page.getByText("A workspace needs at least one admin")).toBeVisible();
  await expect(page.getByLabel("Role for E2E Admin")).toHaveValue("admin");

  await page.getByRole("link", { name: "Activity" }).click();
  await expect(page.getByText("changed E2E Joiner's role from Member to Manager")).toBeVisible();
  await expect(page.getByText("changed E2E Joiner's role from Manager to Admin")).toBeVisible();
  await expect(page.getByText("changed E2E Joiner's role from Admin to Member")).toBeVisible();
  await joiner.close();
});

test("closing a task with unsaved edits asks first", async ({ page }) => {
  // The demo needs no sign-up, and this test never saves, so it leaves the demo as it was.
  await page.goto("/");
  await page.getByRole("button", { name: /Manager/ }).click();
  const card = page.locator(".card").first();
  const original = (await card.locator(".card-title").textContent())!;

  // Answers every prompt (OK or Cancel, as set) and keeps what it asked, so a missing prompt fails the test.
  const asked: string[] = [];
  let answer: "accept" | "dismiss" = "dismiss";
  page.on("dialog", (d) => {
    asked.push(d.message());
    void d[answer]();
  });
  const close = page.getByRole("button", { name: "Close", exact: true });

  // No edits: closes without asking.
  await card.click();
  await expect(page.getByLabel("Title")).toHaveValue(original);
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Title")).toHaveCount(0);
  expect(asked).toEqual([]);

  // Edited: Esc asks, and Cancel keeps the edit.
  await card.click();
  await page.getByLabel("Title").fill("Edited, never saved");
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Title")).toHaveValue("Edited, never saved");
  expect(asked).toEqual(["Discard your unsaved changes?"]);

  // ✕ asks too, and OK throws the edit away.
  answer = "accept";
  await close.click();
  await expect(page.getByLabel("Title")).toHaveCount(0);
  expect(asked).toHaveLength(2);
  await expect(page.locator(".card", { hasText: original }).first()).toBeVisible();
  await expect(page.locator(".card", { hasText: "Edited, never saved" })).toHaveCount(0);

  // So does a half-filled new task.
  await page.getByRole("button", { name: "+ New task" }).click();
  await page.getByLabel("Title").fill("Half typed");
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Title")).toHaveCount(0);
  expect(asked).toHaveLength(3);
  await expect(page.locator(".card", { hasText: "Half typed" })).toHaveCount(0);
});

test("the board works from the keyboard: shortcuts, and moving a card without a mouse", async ({ page }) => {
  await signUp(page, `Keys ${unique()}`);

  await page.keyboard.press("n");
  await page.getByLabel("Title").fill("Move me with the keyboard");
  await page.getByRole("button", { name: "Create task" }).click();
  const card = page.getByRole("button", { name: /Move me with the keyboard/ });
  await expect(page.getByRole("region", { name: "To do" }).getByText("Move me with the keyboard")).toBeVisible();

  await card.focus();
  await page.keyboard.press("Alt+ArrowRight");
  await expect(page.getByRole("region", { name: "In progress" }).getByText("Move me with the keyboard")).toBeVisible();
  await expect(card).toBeFocused();
  await expect(page.getByText(/Moved "Move me with the keyboard" to In progress/)).toBeAttached();

  await page.locator(":focus").blur();
  await page.keyboard.press("/");
  await expect(page.getByLabel("Search tasks")).toBeFocused();
});

test("with a mouse, a card drags to another column", async ({ page }) => {
  await signUp(page, `Mouse ${unique()}`);
  await newTask(page, "Drag me with the mouse");
  const done = page.getByRole("region", { name: "Done" });
  await page.getByRole("region", { name: "To do" }).locator(".card").first().dragTo(done);
  await expect(done.getByText("Drag me with the mouse")).toBeVisible();
  await page.reload(); // and it was saved, not just shown
  await expect(done.getByText("Drag me with the mouse")).toBeVisible();
});

test.describe("on a phone", () => {
  const { defaultBrowserType: _, ...phone } = devices["Pixel 7"];
  test.use(phone);

  test("press and hold a card to drag it to another column", async ({ page, context }) => {
    await signUp(page, `Touch ${unique()}`);
    await newTask(page, "Drag me with a finger");
    const todo = page.getByRole("region", { name: "To do" });
    const inProgress = page.getByRole("region", { name: "In progress" });
    await expect(todo.getByText("Drag me with a finger")).toBeVisible();

    // Real touch input, as a phone sends it: Playwright's mouse can't stand in for a finger.
    const cdp = await context.newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", x = 0, y = 0) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
    const from = (await todo.locator(".card").first().boundingBox())!;
    const to = (await inProgress.boundingBox())!;
    const [x0, y0] = [from.x + from.width / 2, from.y + from.height / 2];
    const [x1, y1] = [to.x + to.width / 2, to.y + 60];

    await touch("touchStart", x0, y0);
    await page.waitForTimeout(600); // comfortably past the 350ms hold
    for (let i = 1; i <= 10; i++) {
      await touch("touchMove", x0 + ((x1 - x0) * i) / 10, y0 + ((y1 - y0) * i) / 10);
      await page.waitForTimeout(30);
    }
    await touch("touchEnd");

    await expect(inProgress.getByText("Drag me with a finger")).toBeVisible();
    await expect(todo.getByText("Drag me with a finger")).toHaveCount(0);
    // Letting go doesn't count as a tap, so the task doesn't open.
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // A plain tap still opens it.
    await inProgress.getByRole("button", { name: /Drag me with a finger/ }).tap();
    await expect(page.getByRole("dialog")).toBeVisible();
  });
});

test("a deleted task can be undone for a few seconds, then it's gone for good", async ({ page }) => {
  await page.clock.install();
  await signUp(page, `Undo ${unique()}`);
  const todo = page.getByRole("region", { name: "To do" });
  const add = async (title: string) => {
    await newTask(page, title);
    await expect(todo.getByText(title)).toBeVisible();
  };
  const remove = async (title: string) => {
    await todo.getByText(title).click();
    await page.getByRole("button", { name: "Delete" }).click();
    await expect(todo.getByText(title)).toHaveCount(0);
  };

  const undo = page.getByRole("status").getByRole("button", { name: "Undo" });

  await add("Changed my mind");
  await remove("Changed my mind");
  await undo.click();
  await expect(todo.getByText("Changed my mind")).toBeVisible();
  // Undone means kept: nothing is sent when the window would have run out.
  await page.clock.fastForward(11_000);
  await page.reload();
  await expect(todo.getByText("Changed my mind")).toBeVisible();

  await remove("Changed my mind");
  const deleted = page.waitForResponse((r) => r.request().method() === "DELETE");
  await page.clock.fastForward(11_000);
  await deleted;
  await expect(undo).toHaveCount(0);
  await page.reload();
  await expect(page.getByText("Your board is empty")).toBeVisible();
});

test("@mentions suggest teammates, are highlighted, and drive the 'Mentions me' filter", async ({ page }) => {
  await signUp(page, `Mentions ${unique()}`);
  for (const title of ["Needs a look", "Nobody mentioned here"]) {
    await newTask(page, title);
  }

  // Nothing matches yet: the board says so, rather than calling itself empty.
  await page.getByLabel("Mentions me").check();
  await expect(page.getByText("No tasks match these filters")).toBeVisible();
  await expect(page.getByText("Your board is empty")).toHaveCount(0);
  await page.getByLabel("Mentions me").uncheck();

  await page.getByRole("region", { name: "To do" }).getByText("Needs a look").click();
  const box = page.getByLabel("Write a comment");
  await box.fill("Can you check this @E2E");
  await expect(page.getByRole("listbox", { name: "Mention someone" }).getByRole("option", { name: "E2E Admin" })).toBeVisible();
  await box.press("Enter"); // picks the suggestion instead of sending
  await expect(box).toHaveValue("Can you check this @E2E Admin ");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.locator("mark.mention", { hasText: "@E2E Admin" })).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();

  await page.getByLabel("Mentions me").check();
  await expect(page.getByText("Needs a look")).toBeVisible();
  await expect(page.getByText("Nobody mentioned here")).toHaveCount(0);
});

test("the board downloads as a CSV of what the filters show", async ({ page }) => {
  await signUp(page, `CSV ${unique()}`);
  for (const [title, priority] of [["Ship it, today", "high"], ["Later maybe", "low"]] as const) {
    await page.getByRole("button", { name: "+ New task" }).click();
    await page.getByLabel("Title").fill(title);
    await page.getByRole("dialog").getByLabel("Priority").selectOption(priority);
    await page.getByRole("button", { name: "Create task" }).click();
    await expect(page.getByText(title)).toBeVisible();
  }
  await page.getByLabel("Priority").selectOption("high");
  await expect(page.getByText("Later maybe")).toHaveCount(0);

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export CSV" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^taskflow-\d{4}-\d{2}-\d{2}\.csv$/);
  const csv = (await (await download.createReadStream()).toArray()).join("");
  const rows = csv.replace(/^\uFEFF/, "").split("\r\n");
  expect(rows[0]).toMatch(/^Title,Status,Priority/);
  expect(rows.slice(1)).toEqual([expect.stringMatching(/^"Ship it, today",To do,High,/)]);
});

test("an admin shares a read-only board link, and can turn it off", async ({ page, browser }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Admin/ }).click();
  await page.getByRole("link", { name: "Team", exact: true }).click();
  await page.getByRole("button", { name: "Create share link" }).click();
  const link = await page.getByLabel("Share link").inputValue();
  expect(link).toMatch(/#share=[0-9a-f]{64}$/);

  // Someone who isn't signed in.
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(link);
  await expect(visitor.getByText("Read-only")).toBeVisible();
  await expect(visitor.getByRole("heading", { name: "Demo workspace" })).toBeVisible();
  await expect(visitor.getByRole("region", { name: "In progress" }).getByText("Design onboarding flow")).toBeVisible();
  await expect(visitor.getByRole("button", { name: "+ New task" })).toHaveCount(0);

  await page.getByRole("button", { name: "Turn off" }).click();
  await expect(page.getByRole("button", { name: "Create share link" })).toBeVisible();
  await visitor.reload();
  await expect(visitor.getByText(/turned off or replaced/)).toBeVisible();
});

test("an open task updates when someone else changes it, without losing your unsaved edits", async ({ page, browser }) => {
  const title = `Live drawer ${unique()}`;
  await page.goto("/");
  await page.getByRole("button", { name: /Manager/ }).click();
  await newTask(page, title);
  await page.getByText(title).click();
  const drawer = page.getByRole("dialog");

  // A teammate in another browser.
  const other = await (await browser.newContext()).newPage();
  await other.goto("/");
  await other.getByRole("button", { name: /Manager/ }).click();
  const edit = async (change: (d: ReturnType<typeof other.getByRole>) => Promise<unknown>) => {
    await other.getByText(title).click();
    const d = other.getByRole("dialog");
    await change(d);
    await d.getByRole("button", { name: "Save changes" }).click();
    await expect(d).toHaveCount(0);
  };

  // Nothing typed here yet: it just updates.
  await edit((d) => d.getByLabel("Priority").selectOption("high"));
  await expect(drawer.getByLabel("Priority")).toHaveValue("high");

  // Mid-edit: their change to another field comes in, and what you typed stays.
  await drawer.getByLabel("Description").fill("My notes");
  await edit((d) => d.getByLabel("Priority").selectOption("low"));
  await expect(drawer.getByLabel("Priority")).toHaveValue("low");
  await expect(drawer.getByLabel("Description")).toHaveValue("My notes");
  await expect(drawer.getByText("Someone else also changed")).toHaveCount(0);

  // Both changed the same field: yours stays, and you're told.
  await drawer.getByLabel("Priority").selectOption("high");
  await edit((d) => d.getByLabel("Priority").selectOption("medium"));
  await expect(drawer.getByText("Someone else also changed the priority")).toBeVisible();
  await expect(drawer.getByLabel("Priority")).toHaveValue("high");
  await drawer.getByRole("button", { name: "Load theirs" }).click();
  await expect(drawer.getByLabel("Priority")).toHaveValue("medium");
  await expect(drawer.getByLabel("Description")).toHaveValue("My notes");
  await expect(drawer.getByText("Someone else also changed")).toHaveCount(0);

  // Saving sends only what you changed, so their edit to another field isn't undone.
  await edit((d) => d.getByLabel("Title").fill(`${title} (renamed)`));
  await drawer.getByRole("button", { name: "Save changes" }).click();
  await page.getByText(`${title} (renamed)`).click();
  await expect(drawer.getByLabel("Description")).toHaveValue("My notes");
  await expect(drawer.getByLabel("Priority")).toHaveValue("medium");

  // Their comments appear too.
  await other.getByText(`${title} (renamed)`).click();
  await other.getByLabel("Write a comment").fill("Looks good");
  await other.getByRole("button", { name: "Send" }).click();
  await expect(drawer.getByText("Looks good")).toBeVisible();
});

test("an open task keeps up after leaving the filters, and says when it's deleted", async ({ page, browser }) => {
  const title = `Followed ${unique()}`;
  await page.goto("/");
  await page.getByRole("button", { name: /Manager/ }).click();
  await newTask(page, title);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("combobox", { name: "Priority" }).selectOption("medium");
  await page.getByText(title).click();
  const drawer = page.getByRole("dialog");

  const other = await (await browser.newContext()).newPage();
  await other.goto("/");
  await other.getByRole("button", { name: /Manager/ }).click();
  await other.getByText(title).click();
  await other.getByRole("dialog").getByLabel("Priority").selectOption("high");
  await other.getByRole("button", { name: "Save changes" }).click();
  // No longer on this board's filtered list, but the open drawer still shows the change.
  await expect(drawer.getByLabel("Priority")).toHaveValue("high");

  await other.getByText(title).click();
  await other.getByRole("button", { name: "Delete" }).click();
  await other.close(); // leaving ends the undo window, so the delete goes through now
  await expect(drawer.getByText("Someone else deleted this task")).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Save changes" })).toHaveCount(0);
});

test("an open board whose session ends returns to sign-in and says why", async ({ page, context, browser }) => {
  await page.goto("/");
  // Someone who was never signed in isn't told their session ended.
  await expect(page.getByRole("button", { name: /Manager/ })).toBeVisible();
  await expect(page.getByText(/session ended|demo was reset/)).toHaveCount(0);
  await page.getByRole("button", { name: /Manager/ }).click();
  await expect(page.locator(".card").first()).toBeVisible();
  // What the nightly reset does to every demo session.
  await context.clearCookies();

  // Any change to the board makes the open one reload, which finds the session gone.
  const other = await (await browser.newContext()).newPage();
  await other.goto("/");
  await other.getByRole("button", { name: /Manager/ }).click();
  await other.getByRole("button", { name: "+ New task" }).click();
  await other.getByLabel("Title").fill(`Ping ${unique()}`);
  await other.getByRole("button", { name: "Create task" }).click();

  await expect(page.getByText(/The demo was reset/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Manager/ })).toBeVisible();
  await page.getByRole("button", { name: /Manager/ }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByText(/The demo was reset/)).toHaveCount(0);
});

test("the dashboard's attention lists say how many more there are", async ({ page }) => {
  await signUp(page, `Busy ${unique()}`);
  const origin = new URL(page.url()).origin;
  const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
  for (let i = 1; i <= 12; i++) {
    const res = await page.request.post("/api/tasks", { data: { title: `Late ${i}`, due_date: daysAgo(i) }, headers: { Origin: origin } });
    expect(res.ok()).toBe(true);
  }
  await page.getByRole("link", { name: "Dashboard" }).click();
  await expect(page.getByText("Late 12")).toBeVisible();
  await expect(page.getByText("+2 more")).toBeVisible();
});

test("Monday night's job writes each workspace a weekly summary, through the queue", async ({ page }) => {
  await signUp(page, `Weekly ${unique()}`);
  await newTask(page, "Something this week");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Fire the nightly job as if it were the coming Monday, 00:00 UTC.
  const monday = new Date();
  monday.setUTCHours(0, 0, 0, 0);
  monday.setUTCDate(monday.getUTCDate() + ((8 - monday.getUTCDay()) % 7 || 7));
  // The local runtime's trigger takes the time in milliseconds.
  const res = await page.request.get(`/cdn-cgi/handler/scheduled?cron=0+0+*+*+*&time=${monday.getTime()}`);
  expect(res.ok()).toBe(true);

  // The queue delivers in the background; the summary shows once the consumer has written it.
  await page.getByRole("link", { name: "Activity" }).click();
  await expect(async () => {
    await page.reload();
    await expect(page.getByText(/1 task added, 0 finished, 0 comments\. Busiest: E2E Admin \(1 change\)/)).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 20_000 });
});

test("the theme follows the system until you pick one, and your pick sticks", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  await page.getByRole("button", { name: /Manager/ }).click();
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  // The browser bar colour in force: the theme-color meta whose media matches.
  const barColour = () =>
    page.evaluate(() => [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')].find((m) => matchMedia(m.media).matches)?.content);
  const theme = page.getByRole("button", { name: /^Theme:/ });
  const dark = await background();
  await expect(theme).toHaveAccessibleName("Theme: match system");
  expect(await barColour()).toBe("#1d2125");

  // Light overrides a dark system, bar included.
  await theme.click();
  await expect(theme).toHaveAccessibleName("Theme: light");
  const light = await background();
  expect(light).not.toBe(dark);
  expect(await barColour()).toBe("#ffffff");

  // Kept across reloads, even on the sign-in screen before the app has a signed-in user.
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: /Manager/ })).toBeVisible();
  expect(await background()).toBe(light);
  expect(await barColour()).toBe("#ffffff");

  await page.getByRole("button", { name: /Manager/ }).click();
  await expect(theme).toHaveAccessibleName("Theme: light");
  await theme.click();
  await expect(theme).toHaveAccessibleName("Theme: dark");
  expect(await background()).toBe(dark);

  // Back to following the system.
  await theme.click();
  await expect(theme).toHaveAccessibleName("Theme: match system");
  await page.emulateMedia({ colorScheme: "light" });
  expect(await background()).toBe(light);
  expect(await barColour()).toBe("#ffffff");
});

test("it can be installed, and fits a phone screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const manifest = await page.locator('link[rel="manifest"]').getAttribute("href");
  const res = await page.request.get(manifest!);
  expect(res.ok()).toBe(true);
  expect(await res.json()).toMatchObject({ name: "TaskFlow", display: "standalone" });

  await page.getByRole("button", { name: /Manager/ }).click();
  await expect(page.locator(".card").first()).toBeVisible();
  for (const tab of ["Board", "Dashboard", "Activity"]) {
    await page.getByRole("link", { name: tab, exact: true }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }

  // The smallest phones, signed in as an admin with more tabs: every tab is on screen, none hidden off the edge.
  await page.setViewportSize({ width: 320, height: 640 });
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("button", { name: /Admin/ }).click();
  for (const tab of ["Board", "Dashboard", "Activity", "Team"]) {
    await expect(page.getByRole("link", { name: tab, exact: true })).toBeInViewport({ ratio: 1 });
  }
  // The top row keeps the brand, theme and sign-out side by side.
  const top = async (name: RegExp) => (await page.getByRole("button", { name }).boundingBox())!.y;
  expect(await top(/^Theme:/)).toBe(await top(/^Sign out$/));
  const brand = (await page.getByRole("link", { name: "TaskFlow" }).boundingBox())!;
  expect(await top(/^Sign out$/)).toBeLessThan(brand.y + brand.height);
});
