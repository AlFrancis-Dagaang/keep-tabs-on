/** What /help answers: the menu words and one example for each thing that can be typed. Static, so it costs no model call. */
export const helpText = [
  "Menu",
  "Accounts · Pending · This week",
  "/scan  check email for new bank messages",
  "/cost  what the AI calls cost, today and this month",
  "/help  this list",
  "",
  "Type it (anything else goes to the AI)",
  "Log: ate 500 mcdo · got paid 20000 salary to BPI · move 500 from BPI to GCash",
  "Change: change the mcdo to 450 · remove the mcdo · make the pending 500 a transfer to GCash",
  "Ask: how much on food this week? · why am I overspending?",
  "Pay: pay Meralco · pay phone from GCash · Ana paid me 500",
  "Goals: add 500 to Laptop from BPI to GCash",
  "Budget: set food budget to 6000 · remove the food limit",
  "Accounts: add an account Maya with 500 · rename Maya to Maya Savings · remove Maya",
  "",
  "Every change shows a card first. Nothing is saved until you tap Confirm; Undo is on payments, goal money and limits.",
].join("\n");
