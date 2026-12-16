const { chromium } = require("playwright"),
  { spawn } = require("node:child_process"),
  assert = require("node:assert/strict");
(async () => {
  const server = spawn(
    process.execPath,
    ["--import", "./dev/register.js", "dev/server.js"],
    { env: { ...process.env, PORT: 8788, PLANNER_LOCAL_DB: ":memory:" } },
  );
  server.stderr.on("data", (v) => console.log(String(v)));
  await new Promise((resolve, reject) => {
    server.once("exit", (code) => reject(new Error("server failed " + code)));
    server.stdout.once("data", resolve);
  });
  const b = await chromium.launch({ channel: "chrome" }).catch((err) => {
    server.kill();
    throw err;
  });
  try {
    const p = await b.newPage({ viewport: { width: 390, height: 844 } });
    const errors = [];
    const watch = (p) => {
      p.on("pageerror", (e) => errors.push(e.message));
      p.setDefaultTimeout(3000);
    };
    watch(p);
    await p.goto("http://127.0.0.1:8788/");
    const act = (p, s) =>
      p
        .locator('[data-act="' + s + '"]')
        .first()
        .click();
    await act(p, "new");
    await p.fill("#new input", "Семья Волковых");
    await p.click("#new button");
    await p.click("dialog [data-act=personal]");
    await p.waitForSelector("[data-act=mute]");
    await act(p, "mute");
    await p.waitForSelector("dialog [data-act=personal]");
    await p.click("dialog [data-act=personal]");
    await p.waitForSelector("[data-act=mute]");
    await act(p, "profile");
    await p.fill("#child input", "Мира");
    await p.selectOption("#child select", "baby");
    await p.click("#child button");
    await act(p, "care:2");
    await p.fill("#amount input", "130");
    await p.click("#journal button");
    await p.getByText("Смесь · 130 мл").waitFor();
    await p.click("#close");
    // Compact mode moves by week and expanded mode by calendar month.
    const selected = async () =>
      (await p.getAttribute(".grid .active", "data-act")).slice(4);
    const initial = await selected();
    const expected = (months, days) => {
      const date = new Date(initial + "T12:00:00Z");
      if (months) date.setUTCMonth(date.getUTCMonth() + months, 1);
      date.setUTCDate(date.getUTCDate() + days);
      return date.toISOString().slice(0, 10);
    };
    for (const delta of [-1, 1]) {
      await act(p, delta < 0 ? "prev" : "next");
      assert.equal(await selected(), expected(0, delta * 7));
      await act(p, delta < 0 ? "next" : "prev");
      assert.equal(await selected(), initial);
    }
    await act(p, "expand");
    for (let i = 1; i <= 13; i++) {
      await act(p, "prev");
      assert.equal(await selected(), expected(-i, 0));
    }
    for (let i = 12; i >= 0; i--) {
      await act(p, "next");
      assert.equal(
        await selected(),
        i ? expected(-i, 0) : initial.slice(0, 8) + "01",
      );
    }
    await act(p, "day:" + initial);
    await act(p, "expand");
    await p.click("#family");
    await act(p, "invite");
    const url = await p.inputValue("#url");
    await p.click("#close");
    const q = await b.newPage({ viewport: { width: 365, height: 788 } });
    watch(q);
    await q.goto(url);
    await act(q, "join");
    await q.getByText("Семья Волковых", { exact: false }).first().waitFor();
    await q.click("#speak");
    if (process.env.TEST_OGG) {
      await q.setInputFiles("#clip", process.env.TEST_OGG);
      await q.waitForFunction(
        () => document.querySelector("#phrase").value.includes("тридцать"),
        null,
        { timeout: 20000 },
      );
    } else
      await q.fill("#phrase", "завтра в восемнадцать тридцать забрать Лёву");
    await q.click("#dict button.primary");
    assert.equal(await q.inputValue("#plan input[name=time]"), "18:30");
    await q.fill("#plan input[name=title]", "Забрать Лёву");
    await q.selectOption("#plan select[name=assignment]", "1");
    await q.click("#plan button.primary");
    await q.locator(".req").waitFor();
    const day = await q.getAttribute(".grid .active", "data-act");
    await p.reload();
    await act(p, "summary");
    await p.locator("dialog .line").first().click();
    await p.locator('dialog [data-act^="claim"]').click();
    await p.waitForSelector("dialog", { state: "hidden" });
    await q.reload();
    await act(q, day);
    await q
      .getByText(/Заберёт Саша/)
      .first()
      .waitFor();
    await q.click(".req .intro");
    await q.fill("#reply input", "Супер");
    await q.click("#reply button");
    await q.locator(".chat").first().waitFor();
    await q.click(".chat button");
    await q.getByText(/❤️ 1/).first().waitFor();
    await q.click("#close");
    await q.click("#add");
    await q.fill("#plan [name=title]", "Маникюр");
    await q.check("#plan [value=range]");
    await q.fill("#plan [name=time]", "18:00");
    await q.fill("#plan [name=endTime]", "19:00");
    await q.check("#plan [name=childcare]");
    await q.selectOption("#plan select[name=assignment]", "1");
    assert.match(await q.innerText("#overlap"), /Саша.*Забрать Лёву/);
    await q.locator("#plan .primary").scrollIntoViewIfNeeded();
    if (process.env.CARE_PREVIEW)
      await q.screenshot({ path: process.env.CARE_PREVIEW });
    await q.click("#plan button.primary");
    await q.waitForSelector("dialog", { state: "hidden" });
    await p.reload();
    await act(p, day);
    const take = p.getByRole("button", { name: "Я с детьми", exact: true });
    p.once("dialog", (d) => d.dismiss());
    await take.click();
    await p.waitForTimeout(120);
    p.once("dialog", (d) => d.accept());
    await take.click();
    await p
      .getByText(/Вы с детьми/)
      .first()
      .waitFor();
    await q.reload();
    await act(q, day);
    await q
      .getByText(/С детьми — Саша/)
      .first()
      .waitFor();
    await q.goto(url);
    await q
      .locator("#family")
      .getByText(/Волков/)
      .waitFor();

    const urlBase = "http://127.0.0.1:8788/";
    await p.goto(urlBase + "chat.html?demo=1");
    await p.click("#start");
    await p.locator("#messages section").first().waitFor();
    await q.goto(urlBase + "chat.html?demo=2");
    await q.click("#example");
    await q.getByRole("button", { name: "Добавить", exact: true }).click();
    await q
      .getByText(/Записано/)
      .first()
      .waitFor();
    await p.reload();
    await p
      .getByText(/План в календаре/)
      .first()
      .waitFor();
    await p.getByText("Открыть событие").first().click();
    await p.waitForSelector("dialog[open]");
    assert.match(await p.innerText("#content"), /18:30/);
    await p.click("#close");
    await p.setViewportSize({ width: 320, height: 750 });
    for (const kind of ["range", "shift", "all"]) {
      await p.click("#add");
      await p.fill("#plan [name=title]", "Смена " + kind);
      await p.click("#plan .quickDates button:nth-child(2)");
      await p.check("#plan [value=" + kind + "]");
      if (kind !== "all") await p.fill("#plan [name=time]", "22:00");
      if (kind === "range") {
        await p.fill("#plan [name=endTime]", "02:00");
        assert.ok(
          (await p.inputValue("#plan [name=endDay]")) >
            (await p.inputValue("#plan [name=day]")),
        );
      }
      assert.ok(
        await p.evaluate(
          () =>
            document.querySelector("dialog").scrollWidth <=
            document.querySelector("dialog").clientWidth,
        ),
      );
      await p.click("#plan .primary");
      await p.waitForSelector("dialog", { state: "hidden" });
      const label = await p
        .locator(".line")
        .filter({ hasText: "Смена " + kind })
        .innerText();
      assert.ok(
        label.includes(
          {
            range: "22:00–02:00 +1",
            shift: "22:00–22:00 +1",
            all: "Весь день",
          }[kind],
        ),
        label,
      );
    }
    await p.click("#add");
    await p.fill("#plan [name=title]", "Тренировка");
    await p.selectOption("#plan [name=who]", "2");
    await p.fill("#plan [name=day]", "2032-03-01");
    await p.fill("#plan [name=time]", "16:00");
    await p.check("#plan [name=weekly]");
    for (const n of [0, 2, 4])
      await p.check('#plan [name=weekDay][value="' + n + '"]');
    await p.fill("#plan [name=untilDate]", "2032-03-12");
    assert.match(await p.innerText("#weekPreview"), /Встреч — 6/);
    assert.ok(await p.isChecked("#plan [name=ride]"));
    await p.locator("#plan .primary").scrollIntoViewIfNeeded();
    assert.ok(
      await p.evaluate(
        () =>
          document.querySelector("dialog").scrollWidth <=
          document.querySelector("dialog").clientWidth,
      ),
    );
    if (process.env.REPEAT_PREVIEW)
      await p.screenshot({ path: process.env.REPEAT_PREVIEW });
    await p.click("#plan .primary");
    await p.getByRole("button", { name: "Я поеду", exact: true }).click();
    await p
      .getByText(/Вы едете/)
      .first()
      .waitFor();
    await act(p, "day:2032-03-03");
    await p.click(".req .intro");
    await p.getByText("Изменить эту встречу").click();
    await p.fill("#plan [name=time]", "17:00");
    await p.click("#plan .primary");
    await p.locator(".req").getByText(/17:00/).waitFor();
    await act(p, "day:2032-03-05");
    assert.match(await p.innerText(".req"), /16:00.*Кто поедет/);
    await act(p, "day:2032-03-01");
    assert.match(await p.innerText(".req"), /16:00.*Вы едете/);
    assert.deepEqual(errors, []);
    console.log("Browser checks passed");
  } finally {
    await b.close();
    server.kill();
  }
})();
