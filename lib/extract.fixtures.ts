// Real emails from the owner's mailbox, redacted (names, account tails, phone, email, address, reference digits). Amounts, dates and wording are as printed.
// Copied unchanged from knowledge/tasks/T-47-fixtures.md. Never edit one to make a test pass: fix the prompt in lib/extract.ts.
export type Fixture = {
  id: string;
  title: string;
  receivedOn: string; // when the email arrived (YYYY-MM-DD, Manila): the date to use when the body prints none
  text: string;
  expected: { amount: number; direction: "in" | "out"; date: string; reference: string | null } | null; // null: not a payment, no row
};

export const fixtures: Fixture[] = [
  {
    id: "F01",
    title: "MariBank card purchase",
    receivedOn: "2026-12-05",
    expected: { amount: 89440, direction: "out", date: "2026-12-05", reference: null },
    text: `Hi JUAN DELA CRUZ,

Your MariCard Debit transaction was successful:

Transaction Amount: PHP 894.40
Merchant: PUREGOLD JR KALAYAAN

Please save this email as reference of your transaction. If unauthorized, please chat with us live on the app.

We look forward to serving you again.

Sincerely,
MariBank Philippines, Inc.`,
  },
  {
    id: "F02",
    title: "MariBank card purchase",
    receivedOn: "2026-12-13",
    expected: { amount: 96000, direction: "out", date: "2026-12-13", reference: null },
    text: `Hi JUAN DELA CRUZ,

Your MariCard Debit transaction was successful:

Transaction Amount: PHP 960.00
Merchant: 7-Eleven-ST0198

Please save this email as reference of your transaction. If unauthorized, please chat with us live on the app.

We look forward to serving you again.

Sincerely,
MariBank Philippines, Inc.`,
  },
  {
    id: "F03",
    title: "MariBank funds received",
    receivedOn: "2026-12-17",
    expected: { amount: 15000, direction: "in", date: "2026-12-17", reference: "318452" },
    text: `Dear JUAN D.,

You have received a funds transfer to your account.

Transaction time: 17 Dec 2026 14:27
Transfer from: GoTyme Bank - 4321
Transfer to: JUAN D. - 1234
Transfer amount: PHP 150.00
Reference No: 318452

Please save this email as reference for your transaction.

We look forward to serving you again.

Yours Sincerely,
MariBank Philippines`,
  },
  {
    id: "F04",
    title: "MariBank Shopee payment",
    receivedOn: "2026-11-29",
    expected: { amount: 9900, direction: "out", date: "2026-11-29", reference: "27493862462002579416" },
    text: `Dear JUAN DELA CRUZ ,

Your payment request has been processed successfully.

Transaction Time: 29 Nov 2026 19:12
Paid from: JUAN DELA CRUZ - Account ending in 1234
Paid to:Shopee - user1234
Payment amount: ₱ 99.00
Payment fee: ₱ 0.00
Reference No: 27493862462002579416

Please keep this email as reference for your transaction.

Thank you,
MariBank Philippines`,
  },
  {
    id: "F05",
    title: "BPI InstaPay sent",
    receivedOn: "2026-12-17",
    expected: { amount: 84000, direction: "out", date: "2026-12-17", reference: "318452" },
    text: `Dear JUAN,

You have successfully submitted your InstaPay Funds Transfer request with the following details.

Interbank Funds Transfer Transaction Details

Confirmation Number R1635113548944
Transaction Date and Time Thursday, Dec 17 2026; 01:01:11 PM (GMT +8)
Transfer From XXXX-XXXX-111 (PAYROLL)
Transfer To 14XXXXX1234
Bank Name MARIBANK PHILIPPINES INC. (A RURAL BANK)
Transfer Amount PHP 840.00
Service Fee PHP 0.00
Total Amount PHP 840.00
Transfer Service INSTAPAY
Transaction Ref No. 318452
Notes

Important Reminders:

• We will never ask for your bank details in exchange for these commonly used credit card perks and benefits such as: annual fee waiver, card upgrade, rewards points redemption and credit card limit increase.

• Never give your OTP, username, account number, birthdate and credit card details such as CVV and expiry date.

• Always check your SMS and email alerts. If you notice any suspicious activity, please lock your access or change your password immediately.

Successful transactions will be credited real time. Should there be any delay in the crediting, and the money is not yet credited after 2 banking days, please visit the Contact Us page at the BPI website or call our 24-hour BPI Contact Center at (+632) 889-10000 and provide this confirmation number R1635113548944 to the phonebanker.`,
  },
  {
    id: "F06",
    title: "BPI Pay via QR",
    receivedOn: "2026-11-01",
    expected: { amount: 100000, direction: "out", date: "2026-11-01", reference: "004630518097475" },
    text: `Dear JUAN,

You have successfully completed your Pay via QR transaction with the following details:

Pay via QR Details
Confirmation Number R1793528819716758880
Date and Time Sunday, Nov 01 2026; 06:26:59 PM (GMT+8)
Pay From XXXX-XXX-111 (SAVINGS ACCOUNT)
Pay To Microvalley Superstore
Amount PHP 1,000.00
Transaction Ref No. 004630518097475
Notes

Keep using the BPI app to Pay via QR and earn BPI Rewards Points for every transaction worth at least Php 400.

Earn 100 BPI Points when you scan a merchant QR Ph code powered by BPI.

Earn 25 BPI Points when you scan any other merchant QR Ph code.

Your BPI Points will be credited within 60 days after month-end. Track and redeem your BPI Points on VYBE.

To learn more, visit the BPI website and search "Earn with the BPI app."

Thank you for choosing BPI!

BPI Digital Channels Team`,
  },
  {
    id: "F07",
    title: "BPI transfer between own accounts",
    receivedOn: "2026-11-22",
    expected: { amount: 300000, direction: "out", date: "2026-11-22", reference: "1795328104645" },
    text: `Dear JUAN,

You have successfully completed your Transfer Money transaction with the following details:

Transfer Money Details

Confirmation Number 1795328104645
Transaction Date and Time Sunday, Nov 22 2026; 02:15:04 PM (GMT +8)
Transfer From XXXX-XXX-111 (PAYROLL)
Transfer To XXXX-XXX-222 (SAVINGS ACCOUNT)
Amount PHP 3,000.00
Notes General Savings

Thank you for using BPI Online.

BPI Digital Channels Team`,
  },
  {
    id: "F08",
    title: "BPI InstaPay received",
    receivedOn: "2026-10-26",
    expected: { amount: 108725, direction: "in", date: "2026-10-26", reference: "20261026GXCHPHM2XXXB000000010123456" },
    text: `Dear JUAN,

You have an incoming interbank funds transfer sent via Instapay with the following details.

Interbank Funds Transfer Transaction Details
Reference Number 20261026GXCHPHM2XXXB000000010123456
Transaction Date and Time Monday, Oct 26 2026; 08:57:15 PM(GMT + 8)
Transfer From XXXXXXXXXXXXX9999
Transfer To XXXXXXXXXX1111
Bank Name G-Xchange, Inc.
Transfer Amount PHP 1,087.25
Transfer Service INSTAPAY

Thank you.

BPI Digital Channels Team`,
  },
  {
    id: "F09",
    title: "CIMB received",
    receivedOn: "2026-12-17",
    expected: { amount: 279500, direction: "in", date: "2026-12-17", reference: null },
    text: `Hi JUAN,

You just received funds to your CIMB account from another bank account holder with the following details:

Transaction date: December 17, 2026 12:53:34 PM PST
Amount: PHP2,795.00
Transferred from: BPI / BPI Family Savings Bank ****1111 via Instapay
Recipient account name: ~JUAN D
Transferred to: CIMB GSave Plus Account ****2222
Note:

Thank you for banking with us!
CIMB Bank Philippines`,
  },
  {
    id: "F10",
    title: "CIMB transfer sent",
    receivedOn: "2026-12-13",
    expected: { amount: 112019, direction: "out", date: "2026-12-13", reference: "ENT2026121310123456" },
    text: `Hi JUAN,

Your transfer to another bank via Instapay with the below details was successfully processed:

Transaction date: December 13, 2026 03:48:02 PM PST

Amount: PHP 1,120.19

Fee: PHP 0.00

Total Amount: PHP 1,120.19

Transferred from: CIMB GSave Plus Account ****2222

Recipient account name: JUAN D.

Transferred to: MARIBANK PHILIPPINES (A RURAL BANK) INC. ****1234 via Instapay

Reference number: ENT2026121310123456

Note:

In the event that funds are not credited to the destination bank in real-time, please allow 2-3 banking days for the transaction to be completed. For unsuccessful transactions, the funds will be credited back to the source CIMB account within 2–3 banking days.

Thank you for banking with us!

CIMB Bank Philippines`,
  },
  {
    id: "F11",
    title: "GCash bills payment",
    receivedOn: "2026-09-29",
    expected: { amount: 16000, direction: "out", date: "2026-09-29", reference: "MP3PMYCPJ8" },
    text: `NBI

Paid via GCASH

Reference Number MP3PMYCPJ8
Contact Number 09000000000

Email Address juan@example.com

Bill Amount 160.00

Fee 0.00

Total ₱ 160.00

Date Sep 29, 2026

GCash Reference No. 676026028

Multisys Reference No. 20262726yDMG5E

Powered by`,
  },
  {
    id: "F12",
    title: "GCash bank transfer",
    receivedOn: "2026-10-26",
    expected: { amount: 109725, direction: "out", date: "2026-10-26", reference: "6046562501234" },
    text: `Successfully Transferred!

Sent via GCash

Bank BPI / VYBE by BPI
Account No. ******1111
Account Name Juan
Receipt sent to juan@example.com
Transfer Date 26 October 2026, 08:57:17PM

Transfer Amount 1087.25
+Fee 10.00

Total 1097.25

InstaPay Invoice No. 10787807
InstaPay Trace No. 000000010787807
Ref No. 6046562501234

POWERED BY

In case funds were not credited to your nominated bank account, please contact the receiving bank and provide the InstaPay Trace No. to confirm status of your transaction.

For assistance, please visit our Help Center.`,
  },
  {
    id: "F13",
    title: "Shopee order payment",
    receivedOn: "2026-12-17",
    expected: { amount: 16100, direction: "out", date: "2026-12-17", reference: "2612176AS85K9Z" },
    text: `Hi user1234,
Payment for order #2612176AS85K9Z has been confirmed. We have notified the seller to start shipping your product(s).

ORDER DETAILS

Order ID: #2612176AS85K9Z
Order Date: 17 Dec 2026 22:42:23
Seller: vusignhomeandliving

1. Deli Vusign 8L/11L Trash Can Shake Lid Garbage Bins with Lid Multi Size
Variation: White（8L）
Quantity: 1
Price: ₱193.00

Subtotal: ₱193.00
Shopee Voucher Discount: ₱12.00
Shopee Voucher Promo code: AWR28C
Shop Voucher Discount: ₱20.00
Shop Voucher Promo code: VUSI45546
Shipping Fee: ₱0.00
Total Payment: ₱161.00

DELIVERY DETAILS

Recipient Name: Juan Dela Cruz
Phone Number: 639000000000
Shipping Address: 1 Sample St, Central, Quezon City, Metro Manila, 1100

PAYMENT DETAILS

Payment Method: Credit/Debit Card
Payment Date: 17 Dec 2026 22:42:27
Amount Paid: ₱161.00

WHAT'S NEXT:

Kindly wait for your shipment. Once you have received and accept the product(s), please confirm this with us on Shopee App.
Cheers,
Shopee Team
Need help? Contact us here.`,
  },
  {
    id: "N01",
    title: "NOT a payment: MariBank Face ID activated",
    receivedOn: "2026-11-18",
    expected: null,
    text: `Hi JUAN DELA CRUZ,

You've successfully activated Face ID for secure and quick access to your account on 18 Nov 2026 19:33.

Any face profile on your mobile device can be used for the MariBank Face ID login service.

If you have not authorized this request, please chat with us live on the MariBank app.

We look forward to serving you again.

Thank you,
MariBank Philippines`,
  },
  {
    id: "N02",
    title: "NOT a payment: BPI Mobile Key activation",
    receivedOn: "2026-11-14",
    expected: null,
    text: `Dear JUAN,

You have successfully activated Mobile Key with the following details:

Mobile Key Activation Details
Confirmation Number 1794664681919
Date and Time Saturday, Nov 14, 2026; 09:58:01 PM (GMT+8)
Device iPhone 15

Thank you for using BPI Online.

BPI Digital Channels Team`,
  },
];
