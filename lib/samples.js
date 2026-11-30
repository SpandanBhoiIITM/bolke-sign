// Three demo documents, so the app can be shown end-to-end without a camera or API key.
// They are fictional and written to contain the traps Bolke Sign is built to catch.

const samples = [
  {
    id: 'loan',
    title: 'Loan agreement (moneylender)',
    title_hi: 'कर्ज़ का कागज़ (साहूकार)',
    text: `LOAN AGREEMENT

This Loan Agreement is made on 12 November 2026 between Shree Ganesh Finance, Main Bazaar, Sitapur (hereinafter "the Lender") and Ramesh Kumar, son of Mohan Lal, Village Kheri (hereinafter "the Borrower").

1. The Lender agrees to give the Borrower a loan amount of Rs. 50,000 (Rupees Fifty Thousand only).
2. The loan shall be repaid in 12 monthly instalments within a period of 12 months.
3. Interest shall be charged at the rate of 3% per month on the full loan amount.
4. If any instalment is not paid on the due date, a late payment penalty of Rs. 500 per day shall be charged until payment.
5. As security for this loan, the Borrower shall keep his gold ornaments and the original title deed of his land with the Lender.
6. If the Borrower fails to pay three instalments, the Lender shall have the right to sell the gold ornaments and take possession of the land without further notice.
7. The Borrower waives his right to go to any court or consumer forum regarding this loan.
8. Pre-closure of the loan is allowed only after 6 months with a pre-closure charge of 5% of the loan amount.
9. Additional charges: ______________________

Signature of Borrower: ______________
Signature of Lender: ______________`
  },
  {
    id: 'rent',
    title: 'Rent agreement',
    title_hi: 'किराये का कागज़',
    text: `RENT AGREEMENT

This Rent Agreement is made on 1 November 2026 between Mr. Sunil Mehta, Flat 4, Andheri East, Mumbai (the "Landlord") and Mr. Arjun Yadav (the "Tenant").

1. The Landlord agrees to let out one room on the ground floor to the Tenant for a period of 11 months starting 1 December 2026.
2. The monthly rent shall be Rs. 9,000 payable on or before the 5th of every month.
3. The Tenant shall pay a security deposit of Rs. 40,000 to the Landlord.
4. There shall be a lock-in period of 11 months. If the Tenant leaves before the end of the lock-in period, the entire security deposit shall be forfeited.
5. If rent is paid after the 5th, a late fee of Rs. 200 per day shall be charged.
6. The agreement shall automatically renew for another 11 months with a 10% increase in rent unless either party gives written notice 2 months before expiry.
7. The Tenant shall bear the cost of all repairs, painting and maintenance of the room.
8. The Landlord may terminate this agreement at any time by giving 15 days notice.
9. Electricity shall be charged at Rs. 15 per unit.

Signature of Tenant: ______________
Signature of Landlord: ______________`
  },
  {
    id: 'consent',
    title: 'Hospital consent form',
    title_hi: 'अस्पताल का सहमति पत्र',
    text: `INFORMED CONSENT FOR SURGERY AND ANAESTHESIA

Patient Name: Meena Devi    Age: 8 years
Hospital: City Care Hospital, Lucknow
Procedure: Appendix removal surgery (Appendectomy) under general anaesthesia.

1. I have been explained the nature of the procedure, its benefits and its risks in a language I understand.
2. I understand that complications may include bleeding, infection, reaction to anaesthesia and, in rare cases, risk to life.
3. I consent to any additional procedure that the doctor considers necessary during the surgery.
4. The estimated cost of the treatment is Rs. 85,000. The final bill may be higher depending on the patient's condition.
5. An advance deposit of Rs. 40,000 is to be paid before the surgery. The deposit is non-refundable.
6. I agree that the hospital and its doctors shall not be held liable for any outcome of the surgery.
7. I authorise the hospital to use photographs and records of the patient for teaching and research.

Name of parent / guardian: ______________
Relationship to patient: ______________
Signature or thumb impression: ______________
Witness: ______________`
  }
];

module.exports = { samples };
