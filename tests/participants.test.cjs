const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

class Element {
  constructor(tagName) {
    this.tagName = tagName;
    this.children = [];
    this.listeners = {};
    this.classList = { add() {}, remove() {} };
    this.attributes = {};
    this.value = "";
    this.textContent = "";
    this._innerHTML = "";
  }

  set innerHTML(value) {
    this._innerHTML = value;
    this.children = [];
    if (value.includes('class="participants"')) {
      const participants = new Element("div");
      participants.className = "participants";
      this.appendChild(participants);
    }
  }

  get innerHTML() {
    return this._innerHTML;
  }

  appendChild(child) {
    child.parent = this;
    this.children.push(child);
  }

  remove() {
    this.parent.children = this.parent.children.filter((child) => child !== this);
  }

  querySelector(selector) {
    return this.children.find((child) => `.${child.className}` === selector);
  }

  querySelectorAll(selector) {
    assert.equal(selector, 'option:not([value=""])');
    return this.children.filter((child) => child.tagName === "option" && child.value !== "");
  }

  addEventListener(event, handler) {
    this.listeners[event] = handler;
  }

  setAttribute(name, value) {
    this.attributes[name] = value;
  }
}

async function loadApp(activities, { signupOk = true, unregisterOk = true } = {}) {
  const elements = Object.fromEntries(
    ["activities-list", "activity", "signup-form", "message", "email"].map((id) => [id, new Element("div")])
  );
  elements.activity.appendChild(new Element("option"));
  elements["signup-form"].reset = () => {
    elements.activity.value = "";
    elements.email.value = "";
  };
  let onReady;
  let getCount = 0;
  const requests = [];
  const document = {
    getElementById: (id) => elements[id],
    createElement: (tagName) => new Element(tagName),
    addEventListener: (event, handler) => {
      assert.equal(event, "DOMContentLoaded");
      onReady = handler;
    },
  };
  const fetch = async (url, options) => {
    requests.push({ url, method: options?.method || "GET" });
    if (!options) {
      getCount++;
      return { json: async () => activities };
    }
    if (options.method === "DELETE") {
      const request = new URL(url, "http://localhost");
      const activityName = decodeURIComponent(request.pathname.split("/")[2]);
      const email = request.searchParams.get("email");
      if (unregisterOk) {
        activities[activityName].participants = activities[activityName].participants.filter(
          (participant) => participant !== email
        );
      }
      return {
        ok: unregisterOk,
        json: async () => unregisterOk ? { message: "Unregistered" } : { detail: "Unregister failed" },
      };
    }
    if (signupOk) {
      activities[elements.activity.value].participants.push(elements.email.value);
    }
    return {
      ok: signupOk,
      json: async () => signupOk ? { message: "Signed up" } : { detail: "Signup failed" },
    };
  };
  const script = readFileSync(join(__dirname, "../src/static/app.js"), "utf8");
  vm.runInNewContext(script, { document, fetch, console, setTimeout() {} });
  onReady();
  await new Promise(setImmediate);
  return { elements, requests, getCount: () => getCount };
}

function activity(participants) {
  return { description: "Activity", schedule: "Fridays", max_participants: 10, participants };
}

test("renders participant emails as text and shows an empty state", async () => {
  const email = "<img src=x onerror=alert(1)>";
  const { elements } = await loadApp({ Chess: activity(["student@example.com", email]), Art: activity([]) });
  const [chess, art] = elements["activities-list"].children;
  const list = chess.querySelector(".participants").children[0];
  assert.equal(list.tagName, "ul");
  assert.deepEqual(list.children.map((item) => item.children[0].textContent), ["student@example.com", email]);
  assert.ok(list.children.every((item) => item.tagName === "li" && item.children[0].innerHTML === ""));
  const button = list.children[0].children[1];
  assert.equal(button.tagName, "button");
  assert.equal(button.type, "button");
  assert.equal(button.attributes["aria-label"], "Unregister student@example.com from Chess");
  assert.equal(art.querySelector(".participants").children[0].textContent, "No participants yet.");
});

test("refreshes participants after a successful signup without duplicating options", async () => {
  const { elements, getCount } = await loadApp({ Chess: activity([]) });
  elements.activity.value = "Chess";
  elements.email.value = "new@example.com";
  await elements["signup-form"].listeners.submit({ preventDefault() {} });

  const card = elements["activities-list"].children[0];
  const participants = card.querySelector(".participants");
  assert.equal(participants.children[0].children[0].children[0].textContent, "new@example.com");
  assert.match(card.innerHTML, /9 spots left/);
  assert.equal(elements.activity.children.length, 2);
  assert.equal(getCount(), 2);
});

test("does not refresh participants after a failed signup", async () => {
  const { elements, getCount } = await loadApp({ Chess: activity([]) }, { signupOk: false });
  elements.activity.value = "Chess";
  elements.email.value = "new@example.com";
  await elements["signup-form"].listeners.submit({ preventDefault() {} });

  assert.equal(getCount(), 1);
  assert.equal(elements.message.textContent, "Signup failed");
  assert.equal(
    elements["activities-list"].children[0].querySelector(".participants").children[0].textContent,
    "No participants yet."
  );
});

test("unregisters the selected participant and refreshes the card", async () => {
  const { elements, requests, getCount } = await loadApp({
    "Chess Club": activity(["student+club@example.com"]),
  });
  elements.activity.value = "Chess Club";
  const button = elements["activities-list"].children[0]
    .querySelector(".participants").children[0].children[0].children[1];
  await button.listeners.click();

  assert.deepEqual(requests[1], {
    method: "DELETE",
    url: "/activities/Chess%20Club/signup?email=student%2Bclub%40example.com",
  });
  const card = elements["activities-list"].children[0];
  assert.equal(card.querySelector(".participants").children[0].textContent, "No participants yet.");
  assert.match(card.innerHTML, /10 spots left/);
  assert.equal(elements.activity.value, "Chess Club");
  assert.equal(elements.activity.children.length, 2);
  assert.equal(getCount(), 2);
});

test("shows unregister errors without removing the participant", async () => {
  const { elements, getCount } = await loadApp(
    { Chess: activity(["student@example.com"]) }, { unregisterOk: false }
  );
  const participants = elements["activities-list"].children[0].querySelector(".participants");
  const button = participants.children[0].children[0].children[1];
  await button.listeners.click();

  assert.equal(participants.children[1].textContent, "Unregister failed");
  assert.equal(button.disabled, false);
  assert.equal(getCount(), 1);
});
