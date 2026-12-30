import type { Metadata } from 'next'
import LegalShell, { A, LI, P, Section, UL } from '../components/legal/LegalShell'
import { legalRobots } from '../lib/legal-pages'

/**
 * Direct debit terms. Pinch Payments links here from its sign-up page (Pinch: Config,
 * Pre-Approval Settings, "Pre-Approval Terms and Conditions Link"), so this address must not change.
 * The wording is the team's own document, word for word. Section 6 promises clients 14 days'
 * notice by email of any change: do not edit the terms without it, and update UPDATED when you do.
 */

const UPDATED = '10 December 2026'
const EMAIL = 'contact@mdmmarketing.com.au'

export const metadata: Metadata = {
  title: 'Direct Debit and Automatic Payment Terms — MD Media Marketing',
  description: 'The terms that apply when you save your bank account or card with MD Media so your invoices are paid automatically.',
  robots: legalRobots(false),
  alternates: { canonical: 'https://www.mdmmarketing.com.au/direct-debit-terms' },
}

export default function DirectDebitTermsPage() {
  const mail = <A href={`mailto:${EMAIL}`}>{EMAIL}</A>
  return (
    <LegalShell
      eyebrow="legal / direct debit"
      title="MD Media Direct Debit and Automatic Payment Terms"
      draft={false}
      vol="Direct debit"
      updated={UPDATED}
      intro={<p style={{ margin: 0 }}>These terms apply when you save your bank account or card with MD Media so that your invoices are paid automatically. We call this a Pre-Approval. They sit alongside your service agreement with MD Media and the Direct Debit Request Service Agreement from our payment provider, Pinch Payments.</p>}
    >
      <Section title="1. Who processes your payments">
        <P>MD Media ABN: 75 681 730 512 uses Pinch Payments (Zootive Pty Ltd) to process payments. Your bank account or card details are stored securely by Pinch, not by MD Media. When you sign up, you also agree to Pinch&rsquo;s Direct Debit Request Service Agreement, which you can view on the sign-up page.</P>
      </Section>

      <Section title="2. What you are agreeing to">
        <P>By setting up a Pre-Approval, you authorise MD Media, through Pinch, to debit your nominated bank account or card for invoices we issue to you under your agreement with us.</P>
        <UL>
          <LI>We will only debit amounts shown on invoices we have sent you.</LI>
          <LI>Each invoice will be debited on its due date.</LI>
          <LI>If a due date falls on a weekend or public holiday, the payment may be processed on the next business day.</LI>
        </UL>
      </Section>

      <Section title="3. We will always let you know first">
        <P>We will email you every invoice before it is debited, showing the amount and the due date. If something on an invoice doesn&rsquo;t look right, please contact us before the due date and we will pause the payment while we sort it out.</P>
      </Section>

      <Section title="4. Your part">
        <UL>
          <LI>Make sure there are enough funds in your account on the due date.</LI>
          <LI>Check with your bank that direct debits can be made from your account.</LI>
          <LI>Keep your payment details up to date, especially if your card expires or you change banks.</LI>
          <LI>Check your bank statements and let us know about anything unexpected.</LI>
        </UL>
      </Section>

      <Section title="5. If a payment fails">
        <P>If a payment is declined or returned by your bank, we will let you know, and Pinch may retry the payment automatically, after 2 days with maximum 3 attempts. The invoice still needs to be paid, and we may ask you to update your payment details.</P>
      </Section>

      <Section title="6. Changing or cancelling">
        <P>You can update your details or cancel your Pre-Approval at any time using the link in your confirmation email, or by contacting us. Please give us at least 3 business days&rsquo; notice before an invoice is due so the change can take effect in time.</P>
        <P>Cancelling your Pre-Approval stops automatic payments, but it does not cancel any amounts you already owe. You will then need to pay future invoices another way.</P>
        <P>If we need to change these terms, we will give you at least 14 days&rsquo; written notice by email.</P>
      </Section>

      <Section title="7. If you think a payment is wrong">
        <P>If you believe a debit was made in error, please contact us as soon as possible at {mail}. We will look into it promptly, and if a mistake was made, we will refund the amount. You can also raise a dispute with your own bank.</P>
      </Section>

      <Section title="8. Your privacy">
        <P>We only use your payment information to process payments for MD Media invoices. Your full bank or card details are held securely by Pinch and are not stored by MD Media. For more information on how Pinch handles your information, see the privacy policy <A href="https://getpinch.com.au/legal/privacy">here</A>.</P>
      </Section>

      <Section title="9. Questions">
        <P>We&rsquo;re always happy to help. Contact Us at {mail}.</P>
      </Section>
    </LegalShell>
  )
}
