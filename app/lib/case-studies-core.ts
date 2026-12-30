/**
 * CASE STUDIES, THEIR OWN SECTION OF THE SITE (29 Dec 2026). /case-studies lists them; /case-studies/<slug> is one.
 *
 * Two kinds live here:
 *  - written for the section, kept in code below (Luxe Laser & Skin Solutions, from the owner's brief of 29 Dec 2026);
 *  - journal posts filed under the "Case study" category in the CMS (BAS Foods, recovered from the old Wix blog
 *    with its pictures). Their old /journal/<slug> address answers 308 to /case-studies/<slug>.
 *
 * No em or en dashes in the copy (house rule for the website).
 */
import type { Faq } from './schema-core'

export type CaseStudySection = {
  heading?: string
  paragraphs: string[]
  bullets?: string[]
  images?: { src: string; alt: string; after?: number }[]
  /** short muted loops shown as a strip under the section (vertical social videos) */
  videos?: CaseStudyVideo[]
  /** one landscape video with sound and controls under the section (a news segment, a finished film) */
  film?: { src: string; poster: string; title: string }
}

export type CaseStudyVideo = { src: string; poster: string; label: string }

export type CaseStudy = {
  slug: string
  client: string
  /** the browser tab and search result */
  metaTitle: string
  metaDescription: string
  /** over the client's name: what we did */
  kicker: string
  headline: string
  intro: string[]
  services: string[]
  cover: { src: string; alt: string } | null
  /** the full-width strip under the title: the client's own videos, playing (instead of the cover) */
  heroVideos?: CaseStudyVideo[]
  /** one landscape film across the page under the title (instead of the cover) */
  heroVideo?: { src: string; poster: string }
  /** the finished film, with sound and controls, before the story */
  film?: { src: string; poster: string; title: string }
  sections: CaseStudySection[]
  /** the four before and after cards, when the study has them */
  results?: 'luxe'
  faqs?: Faq[]
  related?: [label: string, href: string][]
  publishedAt: string
}

/**
 * CMS projects that are case studies (the owner, 29 Dec 2026: Park Noire and Real Deal "can be used as a case study").
 * They render in the case study section at /case-studies/{slug}; their old /work address redirects there
 * (next.config.ts). Every other CMS project stays a Work page.
 */
export const WORK_CASE_STUDIES = ['park-noire', 'real-deal']
/** an old /work slug that now lives under a different case study slug */
export const WORK_SLUG_MOVED: Record<string, string> = { pmi: 'pmi-australia-project-management-awards', 'raffaele-ciuca': 'raffaele-ciuca-70-years', pattons: 'pattons-australian-open-grand-prix' }

/** Where a CMS project's page lives. */
export function workPath(slug: string): string {
  if (WORK_SLUG_MOVED[slug]) return `/case-studies/${WORK_SLUG_MOVED[slug]}`
  return WORK_CASE_STUDIES.includes(slug) ? `/case-studies/${slug}` : `/work/${slug}`
}

/** Is this journal post a case study? (its category in the CMS) */
export function isCaseStudyCategory(category: string | null | undefined): boolean {
  return /^case[\s-]?stud(y|ies)$/i.test(String(category ?? '').trim())
}

/** Where a journal post lives: a case study under /case-studies, everything else under /journal. */
export function postPath(p: { slug: string; category?: string | null }): string {
  return isCaseStudyCategory(p.category) ? `/case-studies/${p.slug}` : `/journal/${p.slug}`
}

export const CASE_STUDIES: CaseStudy[] = [
  {
    slug: 'luxe-laser-skin-solutions',
    client: 'Luxe Laser & Skin Solutions',
    metaTitle: 'Laser & Skin Clinic Marketing Case Study | MD Media',
    metaDescription: 'See how MD Media helped a Melbourne laser and skin clinic improve Meta ads performance, with 90% more reported purchases and 4.22x ROAS in October.',
    kicker: 'Brand positioning, performance content and Meta advertising',
    headline: 'Helping a Melbourne laser and skin clinic grow its online bookings',
    intro: [
      'When Luxe Laser & Skin Solutions came to MD Media, the challenge was to turn interest in its treatments into appointments.',
      'The clinic offered a range of laser, skin and body services, but each appealed to a different customer. We needed to make those differences clear in the advertising, give people enough information to make a booking decision and understand which campaigns were worth investing in.',
    ],
    services: ['Brand positioning and messaging', 'Content strategy and production', 'Meta ads management', 'Treatment landing pages', 'Conversion tracking and optimisation'],
    cover: { src: '/2027/clinic-treatment-still.jpg', alt: 'A facial treatment at Luxe Laser & Skin Solutions, photographed by MD Media' },
    // the clinic's own published Reels, made by MD Media (cut to short silent loops, 29 Dec 2026)
    heroVideos: [
      { src: '/case-studies/luxe/v1.mp4', poster: '/case-studies/luxe/v1.jpg', label: 'Laser hair removal, in the treatment room' },
      { src: '/case-studies/luxe/v2.mp4', poster: '/case-studies/luxe/v2.jpg', label: 'A facial, with the offer on screen' },
      { src: '/case-studies/luxe/v3.mp4', poster: '/case-studies/luxe/v3.jpg', label: 'Skin tightening, the result' },
      { src: '/case-studies/luxe/v4.mp4', poster: '/case-studies/luxe/v4.jpg', label: 'The laser, explained' },
    ],
    sections: [
      {
        heading: 'About',
        images: [{ src: '/case-studies/luxe/p3.jpg', alt: 'The Luxe Laser & Skin Solutions mark, lit on the clinic wall' }],
        paragraphs: [
          'Based in Coburg, Melbourne, Luxe Laser & Skin Solutions offers laser hair removal, skin needling, facial treatments, lymphatic drainage and teeth whitening.',
          'For a clinic with this range of services, marketing needs to address different levels of familiarity with treatments, from someone researching laser for the first time to an existing client ready to rebook.',
        ],
      },
      {
        heading: 'The brief',
        images: [{ src: '/case-studies/luxe/p1.jpg', alt: 'Gift vouchers handed over at the Luxe front desk' }],
        paragraphs: [
          'The priority was online appointment acquisition.',
          'Early account performance was around 1x Meta-reported return on ad spend, and we needed to understand which services, audiences and messages could support more efficient growth.',
          'Sending every interested person directly to a booking page also left little room to explain a treatment or answer common questions before asking them to commit.',
          'We began with awareness and booking campaigns, using the early results to guide subsequent creative and audience tests. The aim was to build a repeatable approach to attracting new customers and bringing interested or existing customers back.',
        ],
      },
      {
        heading: 'Strategy and positioning',
        images: [{ src: '/case-studies/luxe/p2.jpg', alt: 'A lymphatic drainage treatment at Luxe' }],
        paragraphs: [
          'We positioned the clinic around treatment knowledge, the experience of visiting the clinic and clear reasons to book. Instead of relying on discounts alone, we developed content that explained what a treatment involves, addressed common concerns and showed the people and technology behind the service. Offers then gave interested customers a reason to act.',
        ],
      },
      {
        heading: 'Content pillars',
        paragraphs: [],
        bullets: [
          'Treatment demonstrations: Show the actual experience, from facials and lymphatic drainage to laser hair removal, so customers know what to expect.',
          'Education and reassurance: Explain the equipment, treatment process and common questions in straightforward language.',
          'Customer concerns: Build messages around practical reasons people consider treatments, including shaving, irritation and skincare goals.',
          'Offers and booking prompts: Use seasonal promotions, treatment packages and reminders to encourage action among people already considering a visit.',
        ],
        videos: [
          { src: '/case-studies/luxe/v5.mp4', poster: '/case-studies/luxe/v5.jpg', label: 'Education: the team on camera' },
          { src: '/case-studies/luxe/v6.mp4', poster: '/case-studies/luxe/v6.jpg', label: 'Customer concerns: choosing treatments' },
          { src: '/case-studies/luxe/v7.mp4', poster: '/case-studies/luxe/v7.jpg', label: 'Reassurance: what laser feels like' },
        ],
      },
      {
        heading: 'Audience testing and paid acquisition',
        paragraphs: [
          'We tested broad Melbourne audiences alongside more specific groups, including women aged 18 to 34, women aged 35 to 55 and men aged 25 to 45.',
          "Men's creative focused on relevant services such as laser hair removal and teeth whitening.",
          'We separated prospecting from retargeting and rebooking so that someone discovering the clinic did not necessarily receive the same message as someone already familiar with it.',
          'We reviewed creative performance against purchase volume, cost per purchase and conversion value.',
          'Ads that continued to perform as spend increased received greater emphasis, while less efficient combinations were reduced or reworked. Seasonal campaigns, including Black Friday, were tested within this structure.',
        ],
      },
      {
        heading: 'From the ad to the appointment',
        images: [{ src: '/case-studies/luxe/p5.jpg', alt: 'A Luxe Laser & Skin Solutions team member in the clinic' }],
        paragraphs: [
          'We introduced dedicated treatment landing pages rather than relying solely on a direct booking link.',
          'These pages gave customers space to understand the treatment, consider the offer and decide whether to book or enquire about a consultation.',
          'We also worked on the connection between the booking journey and Meta conversion tracking to improve the feedback available for campaign optimisation.',
        ],
      },
      {
        heading: 'The results',
        images: [
          { src: '/case-studies/luxe/p4.jpg', alt: 'Laser hair removal under way at Luxe' },
          { src: '/case-studies/luxe/p6.jpg', alt: 'A facial being prepared at Luxe' },
        ],
        paragraphs: [
          'Between August and October 2026, Meta-reported purchases increased from 388 to 736, a rise of approximately 90%, while ad spend increased by approximately 60%. Cost per reported purchase fell from A$11.14 to A$9.39, and tracked conversion value rose from A$14,625 to A$29,174. Reported ROAS increased from 3.38x to 4.22x.',
          'The account also reached a reported monthly ROAS peak of 6.59x in July 2026. The August to October comparison shows how purchase volume and reported efficiency developed during a later period of increased investment.',
        ],
      },
    ],
    results: 'luxe',
    faqs: [
      ['How can Meta ads help a laser and skin clinic attract customers?', 'Meta ads can introduce treatments to local audiences, explain the experience through video and encourage interested people to book or enquire. Retargeting can also reach people who have previously interacted with the clinic.'],
      ['Why use a dedicated landing page for clinic advertising?', 'A treatment landing page gives prospective customers information about the service and offer before they enter the booking process. It also creates an opportunity to measure engagement and improve the customer journey.'],
      ['How does MD Media measure clinic advertising performance?', 'We review spend, reported purchases, cost per purchase and tracked conversion value alongside campaign, audience and creative performance. Booking and payment records are needed to independently verify actual appointments and revenue.'],
    ],
    related: [
      ['Strategy & Consulting', '/services/strategy'],
      ['Content & Visibility', '/services/content-visibility'],
      ['Campaign Shoots', '/campaign-shoots'],
      ['Attribution Tracking', '/services/attribution-tracking'],
    ],
    publishedAt: '2026-12-29',
  },
  {
    // from PMI's own PAPA 2026 videography brief and the films and photos we delivered (the owner, 29 Dec 2026)
    slug: 'pmi-australia-project-management-awards',
    client: 'PMI Australia',
    metaTitle: 'PMI Australia Project Management Awards 2026 Event Film | MD Media',
    metaDescription: 'How MD Media filmed and photographed the PMI Australia Project Management Awards 2026 at W Melbourne: a hero highlights film, social cuts, winner interviews and a B-roll library.',
    kicker: 'Event film, social content and photography',
    headline: 'Filming the night Australia’s project community celebrates its best',
    intro: [
      'The PMI Australia Project Management Awards recognise the best of Australia’s project community: delivery, leadership, innovation, sustainability, social impact and research. The 2026 awards were held at W Melbourne on Thursday 19 November.',
      'PMI asked us to film the evening as more than a ceremony. The brief was to show the people behind Australia’s project success, and to make someone who was not in the room want to be part of it next year.',
    ],
    services: ['Event videography', 'Hero highlights film', 'Vertical social edits', 'Winner interviews', 'Event photography', 'B-roll library'],
    cover: { src: '/case-studies/pmi/p4.jpg', alt: 'The full room at the PMI Australia Project Management Awards 2026, W Melbourne' },
    heroVideo: { src: '/case-studies/pmi/hero.mp4', poster: '/case-studies/pmi/hero.jpg' },
    film: { src: '/case-studies/pmi/film.mp4', poster: '/case-studies/pmi/hero.jpg', title: 'PMI Australia Project Management Awards 2026: the hero highlights film' },
    sections: [
      {
        heading: 'The brief',
        paragraphs: [
          'The night had to feel prestigious, celebratory, human, inspiring and energetic. Stage moments mattered, but PMI wanted the story to reach past them: the anticipation before a name is read, the reactions of finalists and winners, colleagues celebrating together and the energy of the room.',
          'Candid moments came first and staged footage second. The film follows the shape of the night: anticipation, recognition, celebration and community.',
        ],
        images: [{ src: '/case-studies/pmi/p2.jpg', alt: 'PMI Australia Project Management Awards 2026 signage at W Melbourne' }],
      },
      {
        heading: 'How we covered the night',
        paragraphs: [
          'We started before the doors opened: the venue, the room being set, the signage and the trophies. Then guests arriving, finalists and teams coming in, and the conversations at the bar.',
          'Through the ceremony we covered the host and speakers, every category introduction, finalists listening, the announcements, winners walking to the stage and the handshakes, and sponsors presenting their awards. After the formal part we stayed with the winners: back at their tables, with their teams, and with the photographers.',
          'Key moments were framed for both landscape and vertical, so every award could be cut for social as well as for the main film.',
        ],
        images: [{ src: '/case-studies/pmi/p5.jpg', alt: 'Award winners on stage at the PMI Australia Project Management Awards 2026' }],
      },
      {
        heading: 'The night in their words',
        paragraphs: [
          'From the host’s welcome to the winners walking up to collect their awards, the edits are built from the people in the room. Straight after their awards, while the reaction was fresh, we interviewed selected winners about what the recognition meant, what they were proudest of and what great project management makes possible.',
          'Each answer was asked for in a full sentence, so it could stand alone as a soundbite in the film or as its own social post without the question on screen.',
        ],
        videos: [
          { src: '/case-studies/pmi/v1.mp4', poster: '/case-studies/pmi/v1.jpg', label: '' },
          { src: '/case-studies/pmi/v2.mp4', poster: '/case-studies/pmi/v2.jpg', label: '' },
          { src: '/case-studies/pmi/v3.mp4', poster: '/case-studies/pmi/v3.jpg', label: '' },
          { src: '/case-studies/pmi/v4.mp4', poster: '/case-studies/pmi/v4.jpg', label: '' },
        ],
      },
      {
        heading: 'The community in the room',
        paragraphs: [
          'Sponsors were shown as part of the night rather than in separate logo shots: presenting awards, meeting finalists and talking with guests. The photography covered the arrivals, the media wall, every winner and the whole room together.',
        ],
        images: [
          { src: '/case-studies/pmi/p6.jpg', alt: 'Guests at the PMI media wall, PMI Australia Project Management Awards 2026' },
          { src: '/case-studies/pmi/p7.jpg', alt: 'A winning team celebrating at the PMI Australia Project Management Awards 2026' },
          { src: '/case-studies/pmi/p3.jpg', alt: 'An award announced on stage at the PMI Australia Project Management Awards 2026' },
          { src: '/case-studies/pmi/p1.jpg', alt: 'The ballroom set for the PMI Australia Project Management Awards 2026 at W Melbourne' },
        ],
        videos: [{ src: '/case-studies/pmi/v5.mp4', poster: '/case-studies/pmi/v5.jpg', label: '' }],
      },
      {
        heading: 'What PMI received',
        paragraphs: [
          '• A hero event highlights film, landscape, for PMI’s channels and future awards promotion',
          '• A vertical social highlights film',
          '• Short social videos built from winner interviews, reactions and key moments',
          '• Clean interview clips for each winner we spoke to',
          '• A B-roll library without graphics or music, for PMI to use in future communications',
          '• Event photography from arrivals to the final group shot',
        ],
      },
    ],
    faqs: [
      ['Where were the PMI Australia Project Management Awards 2026 held?', 'At W Melbourne on Thursday 19 November 2026.'],
      ['What did MD Media produce for PMI Australia?', 'A hero event highlights film, a vertical social highlights film, short social videos, winner interview clips, a B-roll library and event photography.'],
      ['Does MD Media film awards nights and corporate events?', 'Yes. We plan coverage around the client’s brief, film for landscape and vertical at the same time, and deliver the hero film, social cuts and photography from one team.'],
    ],
    related: [['Campaign Shoots', '/campaign-shoots'], ['Content & Visibility', '/services/content-visibility']],
    publishedAt: '2026-12-29',
  },
  {
    // from Raffaele Ciuca's Production Partner Brief and its Final Deliverables record (the owner, 29 Dec 2026:
    // "heres the actual info"). Every figure below is from that record; nothing from the proposal's plan.
    slug: 'raffaele-ciuca-70-years',
    client: 'Raffaele Ciuca',
    metaTitle: 'Raffaele Ciuca 70 Years Documentary Case Study | MD Media',
    metaDescription: 'How MD Media made Raffaele Ciuca’s 70 years campaign: a 50 minute feature documentary, 41 finished films, 319 short form pieces and 1,583 edited stills over four months.',
    kicker: 'Feature documentary, campaign content and photography',
    headline: 'Seventy years of a family bridal house, made visible',
    intro: [
      'Raffaele Ciuca has dressed Melbourne brides since 1956. For its 70th year the family wanted more than an anniversary video: a year-long campaign, Then. Now. Always., built on a documentary about what seventy years of dressing brides, building relationships and carrying craftsmanship across generations had created.',
      'MD Media was the production partner. The brief asked for a 3 to 5 minute hero film. Over four months it became a 50 minute feature documentary, with a full campaign library around it.',
      'The campaign was featured at Melbourne Fashion Week, in the Herald Sun and on 9NEWS.',
    ],
    services: ['Feature documentary', 'Interview films and teasers', 'Short form video', 'Carousels', 'Campaign photography', 'Archive scanning'],
    cover: { src: '/case-studies/rc/p10.jpg', alt: 'A bride in a Raffaele Ciuca gown with the atelier team at the fitting' },
    heroVideo: { src: '/2027/films/rc-preview.mp4', poster: '/2027/films/rc-hero.jpg' },
    film: { src: '/2027/films/rc-film.mp4', poster: '/2027/films/rc-hero.jpg', title: 'Raffaele Ciuca, 70 Years: the premiere film' },
    sections: [
      {
        heading: 'The brief',
        paragraphs: [
          'The brief asked for documentary before advertisement: emotional rather than corporate, observed more than directed, premium and timeless, and grounded in real stories.',
          'It had to carry everything at once: the founder’s origins in tailoring, the family across generations, seventy years of archive, the boutiques, the craft of alterations, past and present brides, designers and industry voices, and the future of the house.',
        ],
        images: [{ src: '/case-studies/rc/p1.jpg', alt: 'Framed photographs from the Raffaele Ciuca archive' }],
      },
      {
        heading: 'Seventy years of archive',
        paragraphs: [
          'Archive and present day had to feel inseparable. We scanned 150 archive photographs and documents, from the first shop to the family albums, and wove them through the new footage as animated photographs and evolving shopfronts.',
        ],
        images: [{ src: '/case-studies/rc/teaser.mp4', alt: 'The Raffaele Ciuca 70 years teaser: the archive animated, from Paganica to North Fitzroy' }],
      },
      {
        heading: '28 people, in their own words',
        paragraphs: [
          'We interviewed 28 people across more than 27 sessions: the family, the stylists and alterations team, brides, designers and industry voices. Every interview was transcribed in full, 34 transcript sections, so the story could be built from what people actually said.',
        ],
        videos: [
          { src: '/case-studies/rc/v1.mp4', poster: '/case-studies/rc/v1.jpg', label: '' },
          { src: '/case-studies/rc/v3.mp4', poster: '/case-studies/rc/v3.jpg', label: '' },
          { src: '/case-studies/rc/v2.mp4', poster: '/case-studies/rc/v2.jpg', label: '' },
          { src: '/case-studies/rc/v4.mp4', poster: '/case-studies/rc/v4.jpg', label: '' },
        ],
      },
      {
        heading: 'Ten filming days over four months',
        paragraphs: [
          'From August to mid December 2026 we filmed and recorded on 10 days: 5 core production days, the Melbourne Fashion Week runway, interviews in Armadale on 16 September, the capsule install and Giannarelli shoot on 23 September, a narration session on 2 December, and the Christmas party and documentary screening night on 14 December.',
          'Three more shoot days in November were covered at no charge, including a creative shoot in Brunswick on 27 November.',
        ],
        images: [
          { src: '/case-studies/rc/p5.jpg', alt: 'A Raffaele Ciuca seamstress at work on a gown in the atelier' },
          { src: '/case-studies/rc/p7.jpg', alt: 'A bride being fitted by the Raffaele Ciuca team' },
          { src: '/case-studies/rc/p8.jpg', alt: 'Family photographs from seventy years of Raffaele Ciuca' },
          { src: '/case-studies/rc/p6.jpg', alt: 'The Raffaele Ciuca team at the boutique’s red cart' },
        ],
      },
      {
        heading: 'As seen on 9NEWS',
        paragraphs: [
          'The anniversary reached the evening news. 9NEWS told the Raffaele Ciuca story as a family affair, four generations of one Melbourne bridal house, with Jo Hall reporting from the boutique.',
        ],
        film: { src: '/case-studies/rc/9news.mp4', poster: '/case-studies/rc/9news.jpg', title: '9NEWS: Raffaele Ciuca, a family affair' },
      },
      {
        heading: 'What we delivered',
        paragraphs: [
          '• A 50 minute feature documentary, expanded from the briefed 3 to 5 minute film and delivered on 14 December 2026, with narration and extra review rounds.',
          '• 41 finished films, interview pieces and teasers.',
          '• 319 short form video pieces and 19 carousels.',
          '• 1,583 edited stills (1,501 campaign stills and 82 capsule stills).',
          '• The Christmas party and screening night recap film, capsule video clips and Melbourne Fashion Week content.',
          '• 150 archive scans, full interview transcripts, shoot snippets and the raw footage handover.',
        ],
        images: [
          { src: '/case-studies/rc/p3.jpg', alt: 'A Raffaele Ciuca gown laid out on the Raffaele Ciuca Bridal rug' },
          { src: '/case-studies/rc/p4.jpg', alt: 'The Ciuca family laughing together at the family home' },
          { src: '/case-studies/rc/p9.jpg', alt: 'A bride in a Raffaele Ciuca gown' },
        ],
      },
    ],
    faqs: [
      ['What did MD Media make for Raffaele Ciuca’s 70th anniversary?', 'A 50 minute feature documentary, 41 finished films, interview pieces and teasers, 319 short form videos, 19 carousels and 1,583 edited stills, plus 150 archive scans and full interview transcripts.'],
      ['Where was the Raffaele Ciuca campaign featured?', 'At Melbourne Fashion Week, in the Herald Sun and on 9NEWS.'],
      ['How long is the Raffaele Ciuca documentary?', '50 minutes. The brief asked for a 3 to 5 minute film; it grew into a feature documentary, delivered on 14 December 2026.'],
      ['How long did the production take?', 'Four months, from August to mid December 2026, across 10 filming and recording days, plus 3 extra shoot days at no charge.'],
    ],
    related: [['Campaign Shoots', '/campaign-shoots'], ['Content & Visibility', '/services/content-visibility']],
    publishedAt: '2026-12-29',
  },
  {
    // from Pattons' own project record and the AO 2026 and Grand Prix films and photos we delivered (the owner, 29 Dec 2026: highlight the AO and F1)
    slug: 'pattons-australian-open-grand-prix',
    client: 'Pattons',
    metaTitle: 'Pattons at the Australian Open and the Grand Prix Case Study | MD Media',
    metaDescription: 'How MD Media films the fabric structures Pattons builds at the Australian Open and the Formula 1 Australian Grand Prix, and the content that helped Pattons secure both tenders for 5 to 10 years.',
    kicker: 'Australian Open · Formula 1 Australian Grand Prix',
    headline: 'Engineering you have to stand under to understand',
    intro: [
      'Pattons design, fabricate and install large scale fabric structures for major events and venues across Australia. Their work sits at the Australian Open and the Formula 1 Australian Grand Prix, including a 1,000sqm, 10m high pavilion at Albert Park.',
      'We run their social across every platform and film their builds from the first frame to the finished install. Our content helped Pattons win awards and secure the Australian Open and F1 tenders for 5 to 10 years.',
    ],
    services: ['Content Production', 'Social Media', 'Ongoing Marketing', 'Visual Identity'],
    cover: { src: '/case-studies/pattons/p1.jpg', alt: 'Melbourne Park and the Australian Open 2026 site at dusk' },
    heroVideo: { src: '/case-studies/pattons/hero.mp4', poster: '/case-studies/pattons/hero.jpg' },
    film: { src: '/case-studies/pattons/film.mp4', poster: '/case-studies/pattons/hero.jpg', title: 'Pattons at the Australian Open 2026' },
    sections: [
      {
        heading: 'The brief',
        paragraphs: [
          'Structures at this scale are impressive when you stand underneath them and almost impossible to convey in a single photo. Pattons’ social presence was not doing the engineering justice.',
          'The job was to show the size, the detail and the work behind each build, to the event owners and venues who award the tenders as much as to the public.',
        ],
        images: [{ src: '/case-studies/pattons/p2.jpg', alt: 'Pattons lattice canopies over a guest lounge at the Australian Open 2026' }],
      },
      {
        heading: 'The Australian Open',
        paragraphs: [
          'At the Australian Open 2026 we filmed Pattons’ structures across Melbourne Park: the lattice canopies, the shade structures over the terraces and the builds around Garden Square and the Northern Car Park.',
          'Drone shots give the scale of the site, and the ground shots stay under the fabric, where the engineering is. Each area became its own film, with the Pattons team explaining what was built and why.',
        ],
        images: [
          { src: '/case-studies/pattons/p3.jpg', alt: 'Looking up through a Pattons lattice canopy at the Australian Open 2026' },
          { src: '/case-studies/pattons/p4.jpg', alt: 'Crowds under Pattons canopies lit blue at night, Australian Open 2026' },
        ],
        videos: [
          { src: '/case-studies/pattons/v1.mp4', poster: '/case-studies/pattons/v1.jpg', label: '' },
          { src: '/case-studies/pattons/v2.mp4', poster: '/case-studies/pattons/v2.jpg', label: '' },
          { src: '/case-studies/pattons/v3.mp4', poster: '/case-studies/pattons/v3.jpg', label: '' },
          { src: '/case-studies/pattons/v4.mp4', poster: '/case-studies/pattons/v4.jpg', label: '' },
        ],
      },
      {
        heading: 'The Formula 1 Australian Grand Prix',
        paragraphs: [
          'At Albert Park, Pattons’ builds for the Grand Prix include a 1,000sqm pavilion standing 10m high. We filmed it from the air and from underneath, alongside the hospitality structures around the circuit.',
        ],
        images: [
          { src: '/case-studies/pattons/p8.jpg', alt: 'Albert Park from the air during the Formula 1 Australian Grand Prix, with a Pattons pavilion in the foreground' },
          { src: '/case-studies/pattons/p9.jpg', alt: 'Inside a Pattons lattice pavilion at the Formula 1 Australian Grand Prix' },
        ],
        videos: [
          { src: '/case-studies/pattons/v5.mp4', poster: '/case-studies/pattons/v5.jpg', label: '' },
          { src: '/case-studies/pattons/v6.mp4', poster: '/case-studies/pattons/v6.jpg', label: '' },
          { src: '/case-studies/pattons/v7.mp4', poster: '/case-studies/pattons/v7.jpg', label: '' },
          { src: '/case-studies/pattons/v8.mp4', poster: '/case-studies/pattons/v8.jpg', label: '' },
        ],
      },
      {
        heading: 'Filmed to the build calendar',
        paragraphs: [
          'The content calendar is mapped to Pattons’ project schedule rather than a posting grid. Installs happen on tight timelines and often inside live event windows, so access is cleared and shoots are planned well in advance. Working off their build calendar puts us on site at the right moment.',
          'We film the builds as they progress, so each structure is documented as a journey from first frame to finished install. Recent work runs from the launch of the IC8, an 8m inverted conic, to the event builds at the Open and the Grand Prix.',
        ],
        images: [
          { src: '/case-studies/pattons/p6.jpg', alt: 'Pattons conic sails beside the Brabham Grandstand at the Formula 1 Australian Grand Prix' },
          { src: '/case-studies/pattons/p5.jpg', alt: 'Crowds under a Pattons shade structure lit pink at night, Australian Open 2026' },
        ],
      },
      {
        heading: 'What it did for Pattons',
        paragraphs: [
          'Our content helped Pattons win awards and secure the Australian Open and F1 tenders for 5 to 10 years.',
        ],
      },
    ],
    faqs: [
      ['What does Pattons build at the Australian Open and the Grand Prix?', 'Large scale fabric structures: lattice canopies and shade structures across Melbourne Park for the Australian Open, and builds at Albert Park for the Formula 1 Australian Grand Prix, including a 1,000sqm, 10m high pavilion.'],
      ['What does MD Media do for Pattons?', 'We run Pattons’ social across every platform and film their builds, from aerial and on the ground films of each event to the launch of new structures such as the IC8.'],
      ['What did the content do for Pattons?', 'It helped Pattons win awards and secure the Australian Open and F1 tenders for 5 to 10 years.'],
    ],
    related: [['Content & Visibility', '/services/content-visibility'], ['Campaign Shoots', '/campaign-shoots']],
    publishedAt: '2026-12-29',
  },
]

export const LUXE_PATH = '/case-studies/luxe-laser-skin-solutions'

/** What a journal-post case study gets on its page beyond the CMS text: the film at the top, the services links. */
export const POST_EXTRAS: Record<string, { heroVideo?: { src: string; poster: string }; heroVideos?: CaseStudyVideo[]; videos?: CaseStudyVideo[]; related?: [string, string][] }> = {
  'bas-foods-mediterranean-grocery-case-study-melbourne': {
    // their own posted Reels, full quality and in their own shape (the owner, 29 Dec 2026: the old clip was small and cropped)
    heroVideos: [
      { src: '/case-studies/bas/v1.mp4', poster: '/case-studies/bas/v1.jpg', label: 'Products from every corner of the Mediterranean' },
      { src: '/case-studies/bas/v2.mp4', poster: '/case-studies/bas/v2.jpg', label: 'The blind cheese tasting' },
      { src: '/case-studies/bas/v3.mp4', poster: '/case-studies/bas/v3.jpg', label: 'Asking shoppers in the aisles' },
      { src: '/case-studies/bas/v4.mp4', poster: '/case-studies/bas/v4.jpg', label: 'Reading the comments on the viral video' },
    ],
    videos: [
      { src: '/case-studies/bas/v5.mp4', poster: '/case-studies/bas/v5.jpg', label: 'Christmas in the warehouse' },
      { src: '/case-studies/bas/v6.mp4', poster: '/case-studies/bas/v6.jpg', label: 'The team on their favourite products' },
      { src: '/case-studies/bas/v7.mp4', poster: '/case-studies/bas/v7.jpg', label: 'Street interviews' },
    ],
    related: [['Branding Suite', '/services/branding-suite'], ['Content & Visibility', '/services/content-visibility'], ['Campaign Shoots', '/campaign-shoots']],
  },
}

/**
 * Our own case studies as Journal entries, so the Journal's "Case study" topic lists every case study and not only
 * the ones written as posts (the owner, 29 Dec 2026: "in the journal I can see a case study part, but Luxe is not
 * there"). The category matches the CMS posts' own, so they share one chip; postPath sends them to /case-studies.
 */
export function caseStudiesAsPosts(category = 'Case study') {
  return CASE_STUDIES.map(c => ({
    id: null, slug: c.slug, title: c.headline, standfirst: c.metaDescription, category,
    coverUrl: c.cover?.src ?? '', readMins: 6, publishedAt: c.publishedAt,
    dateLabel: new Date(c.publishedAt + 'T00:00:00').toLocaleDateString('en-AU', { month: 'long', year: 'numeric' }),
    featured: false, sections: [],
  }))
}

/**
 * A /work project's own films, cut from the posts we made for them (the owner, 29 Dec 2026, of Real Deal: "do we not
 * have any assets" in the CMS; the Reels were downloaded from their Instagram, posts before November being ours).
 * The work page shows `heroVideos` across the top and `videos` after the story.
 */
const rd = (n: number) => ({ src: `/case-studies/real-deal/v${n}.mp4`, poster: `/case-studies/real-deal/v${n}.jpg`, label: '' })
const pn = (n: number) => ({ src: `/case-studies/park-noire/v${n}.mp4`, poster: `/case-studies/park-noire/v${n}.jpg`, label: '' })
export const WORK_EXTRAS: Record<string, { heroVideo?: { src: string; poster: string }; heroVideos?: CaseStudyVideo[]; videos?: CaseStudyVideo[]; film?: { src: string; poster: string; title: string }; gallery?: string[]; card?: string }> = {
  'real-deal': { heroVideos: [rd(1), rd(2), rd(3), rd(4)], videos: [rd(5), rd(6), rd(7)] },
  // the November 2026 campaign (the owner, 29 Dec 2026: the old videos were out of date)
  'park-noire': {
    heroVideo: { src: '/case-studies/park-noire/hero.mp4', poster: '/case-studies/park-noire/hero.jpg' },
    film: { src: '/case-studies/park-noire/film.mp4', poster: '/case-studies/park-noire/hero.jpg', title: 'Park Noire: the November campaign film' },
    videos: [pn(1), pn(2), pn(3), pn(4)],
    gallery: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => `/case-studies/park-noire/p${n}.jpg`),
    card: '/case-studies/park-noire/hero.jpg',
  },
}
