// Sends the 6-digit code of api/_link.js. OFF by default: it needs a sender mailbox (Redox) and SIDES_LINK_CODES=1.
// TRANSPORT is empty on purpose: it depends on the mailbox (SMTP, Gmail API, an email API…). Whoever adds it writes one function,
// async ({ to, subject, text }) => void that throws if the email didn't leave. Never log `text`: it carries the code.
let TRANSPORT = null;
const on = () => process.env.SIDES_LINK_CODES === "1" && typeof TRANSPORT === "function";
const message = (to, code, minutes) => ({ to, subject: "Your Dentro code: " + code,
  text: "Your code to link this email to your Dentro profile is " + code + ". It works for " + minutes + " minutes.\n\n"
    + "Tickets you buy on Dentro may be sent to this address once it is linked.\n\n"
    + "Didn't ask for it? Ignore this email and don't share the code: nothing is linked without it." });
async function send(to, code, minutes) {
  if (!on()) throw new Error("link_code_off");
  await TRANSPORT(message(to, code, minutes));
}
module.exports = { on, send, message, use: f => { TRANSPORT = f; } };
