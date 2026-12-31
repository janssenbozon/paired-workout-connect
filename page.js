// The page where someone says yes or no to an AI, and can disconnect it later.
//
// The sign-in lives only in this script's memory. Closing the page forgets it, and it is separate from the sign-in on
// the phone, so nothing here can sign the phone out.

import { config } from "./config.js";
import { explain, isSafeToFollow, whoIsAt } from "./rules.js";

const request = new URLSearchParams(location.search).get("authorization_id");
const $ = (id) => document.getElementById(id);
let token = null;

class Problem extends Error {}

async function supabase(method, path, body) {
  let response;
  try {
    response = await fetch(`${config.supabaseUrl}/auth/v1${path}`, {
      method,
      headers: {
        apikey: config.publishableKey,
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Problem("No connection. Check your internet and try again.");
  }
  const answer = await response.json().catch(() => null);
  if (!response.ok) throw new Problem(explain(response.status, answer?.error_code));
  return answer;
}

// Drawing ------------------------------------------------------------------------------------------------------------

/** Text always goes in as text, never as HTML, so a name with code in it stays a harmless name. */
function element(kind, text, className) {
  const made = document.createElement(kind);
  if (text) made.textContent = text;
  if (className) made.className = className;
  return made;
}

function list(title, items) {
  const made = element("ul");
  made.append(...items.map((item) => element("li", item)));
  return [element("h2", title), made];
}

/** A button that can't be pressed twice, and that says so when something goes wrong. */
function button(text, action, className) {
  const made = element("button", text, className);
  made.onclick = async () => {
    const all = document.querySelectorAll("button");
    $("problem").hidden = true;
    all.forEach((one) => one.disabled = true);
    try {
      await action();
    } catch (error) {
      if (!(error instanceof Problem)) console.error(error);
      $("problem").textContent = error instanceof Problem ? error.message : explain();
      $("problem").hidden = false;
    }
    all.forEach((one) => one.disabled = false);
  };
  return made;
}

function show(title, body = [], buttons = []) {
  $("title").textContent = title;
  $("body").replaceChildren(...body);
  $("buttons").replaceChildren(...buttons);
}

// The steps ------------------------------------------------------------------------------------------------------------

async function signIn() {
  if (!globalThis.AppleID) throw new Problem("Apple's sign-in didn't load. Turn off content blockers for this page and reload it.");
  // The same trick as in the app: Apple signs a fingerprint of a random word, and Supabase gets the word itself. A note
  // that was stolen from another sign-in has the wrong fingerprint.
  const word = crypto.randomUUID() + crypto.randomUUID();
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(word));
  const fingerprint = [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  let note;
  try {
    AppleID.auth.init({
      clientId: config.appleServicesId,
      redirectURI: location.origin + location.pathname,
      usePopup: true,
      nonce: fingerprint,
    });
    note = (await AppleID.auth.signIn()).authorization.id_token;
  } catch (error) {
    if (["popup_closed_by_user", "user_cancelled_authorize"].includes(error?.error)) return;
    console.error(error);
    throw new Problem("Apple couldn't sign you in. Try again.");
  }
  token = (await supabase("POST", "/token?grant_type=id_token", { provider: "apple", id_token: note, nonce: word })).access_token;
  await (request ? askForApproval() : showConnections());
}

/** Goes back to the AI, but only to an address on our list. */
async function returnToAi(link) {
  if (!isSafeToFollow(link)) throw new Problem("This request leads to an address we don't know, so it was stopped.");
  // This page's own sign-in is done. The AI has its own, which stays.
  await supabase("POST", "/logout?scope=local").catch(() => {});
  location.assign(link);
}

async function askForApproval() {
  const path = `/oauth/authorizations/${encodeURIComponent(request)}`;
  const details = await supabase("GET", path);
  // They said yes to this one before, so Supabase already has the answer ready.
  if (!details.authorization_id) return returnToAi(details.redirect_url);

  const ai = whoIsAt(details.redirect_uri);
  if (!ai) {
    show("This isn't Claude or Muse", [
      element("p", "Something asked to read your workouts, but it isn't on our list, so it was stopped. Nothing was shared."),
      element("p", `It would have sent your key to: ${details.redirect_uri}`),
    ]);
    return;
  }
  const answer = (action) => async () => returnToAi((await supabase("POST", `${path}/consent`, { action })).redirect_url);
  const company = ai === "Muse" ? "Meta" : "Anthropic";
  show(`Let ${ai} read your workouts?`, [
    ...list("It can read", ["Your finished workouts", "Your exercises, weights and reps"]),
    ...list("It can't", ["Add, change or delete anything", "See your partner's numbers", "See anything from Apple Health"]),
    element("h2", "Good to know"),
    element("p", `What ${ai} reads goes to ${company}. You can disconnect it at any time on this page: ${location.origin}${location.pathname}`),
  ], [button(`Allow ${ai}`, answer("approve"), "main"), button("Don't allow", answer("deny"))]);
}

async function showConnections() {
  const grants = await supabase("GET", "/user/oauth/grants");
  const rows = grants.map(({ client, granted_at }) => {
    const row = element("div", null, "row");
    const since = new Date(granted_at).toLocaleDateString(undefined, { dateStyle: "medium" });
    row.append(element("span", `${client.name || "An AI"}, since ${since}`), button("Disconnect", async () => {
      await supabase("DELETE", `/user/oauth/grants?client_id=${encodeURIComponent(client.id)}`);
      await showConnections();
    }, "small"));
    return row;
  });
  show("Connected AIs", rows.length ? rows : [element("p", "No AI can read your workouts.")]);
}

// Another site could put this page in an invisible frame and trick someone into pressing Allow. So it refuses to be framed.
if (window.top !== window.self) {
  show("Open this page in its own window");
} else {
  show(request ? "Connect an AI" : "Manage connected AIs", [
    element("p", request
      ? "An AI is asking to read your workouts. Sign in with the Apple Account you use in the app, and you'll see who it is before you decide."
      : "Sign in with the Apple Account you use in the app to see which AIs can read your workouts."),
  ], [button("Sign in with Apple", signIn, "main")]);
}
