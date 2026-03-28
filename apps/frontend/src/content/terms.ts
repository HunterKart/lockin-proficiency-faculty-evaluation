export type TermsSection = {
  id: string
  title: string
  paragraphs: string[]
}

export const termsSections: TermsSection[] = [
  {
    id: 'overview',
    title: 'Overview',
    paragraphs: [
      'These Terms & Conditions govern use of the Proficiency public site. By browsing or submitting a contact inquiry, you agree to follow the guidelines below.',
      'If you are evaluating the platform on behalf of an institution, you confirm that you have the authority to inquire about enterprise services.',
    ],
  },
  {
    id: 'acceptable-use',
    title: 'Acceptable Use',
    paragraphs: [
      'You agree not to misuse the public site, attempt to disrupt service, or upload malicious content. Automated harvesting, credential stuffing, or denial-of-service activity is prohibited.',
      'Rate limits help protect availability for prospective customers. Additional restrictions may apply once you sign a formal services agreement.',
    ],
  },
  {
    id: 'information',
    title: 'Submitted Information',
    paragraphs: [
      'Contact inquiries should include accurate institutional information so our team can respond effectively. Do not share sensitive personal data, student records, or confidential institutional documents through this form.',
      'We retain inquiries only long enough to follow up and assess interest in Proficiency. Requests to update or delete inquiry data can be sent at any time.',
    ],
  },
  {
    id: 'updates',
    title: 'Updates & Contact',
    paragraphs: [
      'We may revise these terms as the platform evolves. Changes take effect when posted here, and we will highlight material updates for clarity.',
      'Questions about these terms can be directed to our team via the Contact Us form or by replying to any outreach from Proficiency.',
    ],
  },
]
