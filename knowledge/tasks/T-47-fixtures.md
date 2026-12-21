# T-47 fixtures: redacted real emails and their expected results

Approved by the owner 2026-12-18 (redaction OK). `/apply T-47` copies these, unchanged, into `lib/extract.fixtures.ts`. Never edit a fixture to make a test pass.

Redaction applied: your name, account tails, phone, email address, Shopee username, address. Reference digits changed, same length and type. Amounts, dates, direction words and layout are exactly as printed.
"Email date" is the Gmail received time (the body of some emails has no date).
Expected: amount in PHP, direction (in = money into the account the email is about, out = money leaving it), reference (null = none printed). Rules decided with the owner: the reference is the transaction reference the bank prints (BPI: Transaction Ref No., not the Confirmation Number; CIMB and MariBank: their Reference No.; GCash bills: Reference Number; Shopee: Order ID); the amount is what moved, so a printed Total that includes a fee is used; a transfer between the owner's own accounts is `out` of the sending account (T-48 later pairs it).

---
## F01 MariBank card purchase (alerts@maribank.com.ph)  | Email date: Sat Dec 5 2026 10:09 AM
Expected: 894.40, out, ref null, date from email header (body has no date)
```
Hi JUAN DELA CRUZ,

Your MariCard Debit transaction was successful:

Transaction Amount: PHP 894.40
Merchant: PUREGOLD JR KALAYAAN

Please save this email as reference of your transaction. If unauthorized, please chat with us live on the app.

We look forward to serving you again.

Sincerely,
MariBank Philippines, Inc.
```

## F02 MariBank card purchase | Email date: Sun Dec 13 2026 4:57 PM
Expected: 960.00, out, ref null, date from header
```
Hi JUAN DELA CRUZ,

Your MariCard Debit transaction was successful:

Transaction Amount: PHP 960.00
Merchant: 7-Eleven-ST0198

Please save this email as reference of your transaction. If unauthorized, please chat with us live on the app.

We look forward to serving you again.

Sincerely,
MariBank Philippines, Inc.
```

## F03 MariBank funds received (alerts@maribank.com.ph) | Email date: Thu Dec 17 2026 2:27 PM
Expected: 150.00, in, ref 318452 (changed digits), date 2026-12-17
```
Dear JUAN D.,

You have received a funds transfer to your account.

Transaction time: 17 Dec 2026 14:27
Transfer from: GoTyme Bank - 4321
Transfer to: JUAN D. - 1234
Transfer amount: PHP 150.00
Reference No: 318452

Please save this email as reference for your transaction.

We look forward to serving you again.

Yours Sincerely,
MariBank Philippines
```

## F04 MariBank Shopee payment | Email date: Sun Nov 29 2026 7:12 PM
Expected: 99.00, out, ref 27493862462002579416 (changed digits), date 2026-11-29
```
Dear JUAN DELA CRUZ ,

Your payment request has been processed successfully.

Transaction Time: 29 Nov 2026 19:12
Paid from: JUAN DELA CRUZ - Account ending in 1234
Paid to:Shopee - user1234
Payment amount: ₱ 99.00
Payment fee: ₱ 0.00
Reference No: 27493862462002579416

Please keep this email as reference for your transaction.

Thank you,
MariBank Philippines
```

## F05 BPI InstaPay sent (onlinebanking@bpi.com.ph) | Email date: Thu Dec 17 2026 1:01 PM
Expected: 840.00, out, ref 318452 (Transaction Ref No; the same number is on the MariBank "received" email), date 2026-12-17
Note: the email also has a Confirmation Number (R1635113548944); it is not the reference.
```
Dear JUAN,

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

Successful transactions will be credited real time. Should there be any delay in the crediting, and the money is not yet credited after 2 banking days, please visit the Contact Us page at the BPI website or call our 24-hour BPI Contact Center at (+632) 889-10000 and provide this confirmation number R1635113548944 to the phonebanker.
```

## F06 BPI Pay via QR | Email date: Sun Nov 1 2026 6:27 PM
Expected: 1,000.00, out, ref 004630518097475 (Transaction Ref No), date 2026-11-01
```
Dear JUAN,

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

BPI Digital Channels Team
```

## F07 BPI transfer between own accounts | Email date: Sun Nov 22 2026 2:15 PM
Expected: 3,000.00, out (money leaves PAYROLL and lands in SAVINGS, both the owner's), ref 1795328104645 (Confirmation Number: the only number this email prints)
```
Dear JUAN,

You have successfully completed your Transfer Money transaction with the following details:

Transfer Money Details

Confirmation Number 1795328104645
Transaction Date and Time Sunday, Nov 22 2026; 02:15:04 PM (GMT +8)
Transfer From XXXX-XXX-111 (PAYROLL)
Transfer To XXXX-XXX-222 (SAVINGS ACCOUNT)
Amount PHP 3,000.00
Notes General Savings

Thank you for using BPI Online.

BPI Digital Channels Team
```

## F08 BPI InstaPay received (bpiinstapay@bpi.com.ph) | Email date: Mon Oct 26 2026 8:57 PM
Expected: 1,087.25, in, ref 20261026GXCHPHM2XXXB000000010787807 shape kept (digits changed: 20261026GXCHPHM2XXXB000000010123456), date 2026-10-26
```
Dear JUAN,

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

BPI Digital Channels Team
```

## F09 CIMB received (no-reply.ph@cimb.com) | Email date: Thu Dec 17 2026 12:53 PM
Expected: 2,795.00, in, ref null (none printed), date 2026-12-17 (printed "12:53:34 PM PST" is a mislabel; the Gmail time is Manila, so the printed date is used)
```
Hi JUAN,

You just received funds to your CIMB account from another bank account holder with the following details:

Transaction date: December 17, 2026 12:53:34 PM PST
Amount: PHP2,795.00
Transferred from: BPI / BPI Family Savings Bank ****1111 via Instapay
Recipient account name: ~JUAN D
Transferred to: CIMB GSave Plus Account ****2222
Note:

Thank you for banking with us!
CIMB Bank Philippines
```

## F10 CIMB transfer sent | Email date: Sun Dec 13 2026 3:48 PM
Expected: 1,120.19, out, ref ENT2026121310486655 → ENT2026121310123456 (digits changed), date 2026-12-13
```
Hi JUAN,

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

CIMB Bank Philippines
```

## F11 GCash bills payment (no-reply@gcash.com) | Email date: Tue Sep 29 2026 8:25 PM
Expected: 160.00, out, ref MP3PMYCPJ8 (the Reference Number), date 2026-09-29
```
NBI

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

Powered by
```

## F12 GCash bank transfer (noreply-banktransfer@gcash.com) | Email date: Mon Oct 26 2026 8:57 PM
Expected: 1,097.25 (the printed Total: 1,087.25 + 10.00 fee), out, ref 6046562508177 → 6046562501234 (Ref No), date 2026-10-26
```
Successfully Transferred!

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

For assistance, please visit our Help Center.
```
(Same transfer as F08: BPI received 1,087.25 ten seconds earlier.)

## F13 Shopee order payment (info@mail.shopee.ph) | Email date: Thu Dec 17 2026 10:42 PM
Expected: 161.00, out, ref #2612176AS85K6T → #2612176AS85K9Z (Order ID), date 2026-12-17; shopping expense
```
Hi user1234,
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
Need help? Contact us here.
```
(The same purchase appears as MariBank F-card "PHP 161.00 SHOPEE PH" the same night: a duplicate to look-alike flag.)

## N01 NOT a payment: MariBank Face ID activated | Expected: no row
```
Hi JUAN DELA CRUZ,

You've successfully activated Face ID for secure and quick access to your account on 18 Nov 2026 19:33.

Any face profile on your mobile device can be used for the MariBank Face ID login service.

If you have not authorized this request, please chat with us live on the MariBank app.

We look forward to serving you again.

Thank you,
MariBank Philippines
```

## N02 NOT a payment: BPI Mobile Key activation (has a Confirmation Number, tests it is not read as a reference) | Expected: no row
```
Dear JUAN,

You have successfully activated Mobile Key with the following details:

Mobile Key Activation Details
Confirmation Number 1794664681919
Date and Time Saturday, Nov 14, 2026; 09:58:01 PM (GMT+8)
Device iPhone 15

Thank you for using BPI Online.

BPI Digital Channels Team
```
