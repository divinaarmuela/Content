/**
 * CLIENT REVIEWS FROM GOOGLE (the owner, 28 Dec 2026: "add reviews and client testimonials", "say Google and get their
 * circle icons"). Quoted word for word from the owner's paste of the Google listing; where Google cut a review at
 * "More", only the visible words are used, ended at a full sentence. The circles are Google's own lettered style.
 */
const REVIEWS: { name: string; meta: string; when: string; text: string; color: string }[] = [
  { name: 'Mark Guglielmino', meta: '11 reviews', when: '8 months ago', color: '#7B1FA2', text: 'The team at MD Media are the ultimate professionals. Trustworthy, knowledgeable and hard working beyond belief. Divina and Martin are the power team, working together to create amazing social media content for me. Their skills compliment each other perfectly and the end product is professional videos and content with structure, presence and attention. Looking forward to working with these guys long term!' },
  { name: 'Jess Carter', meta: 'Local Guide · 47 reviews', when: '4 months ago', color: '#00897B', text: 'Working with this team has been a dream. They listen to me, they are so well organised, incredibly responsive and they deliver! On time! Thank you for your hard work and collaborative approach, I’m so glad I found you.' },
  { name: 'Angelique Mangion', meta: '1 review', when: '6 months ago', color: '#C2185B', text: 'I can’t recommend MD Media enough. They helped me through a complete brand redesign and service launch, and the entire process was seamless from start to finish.' },
  { name: 'Shan Narkhede', meta: 'Local Guide · 22 reviews', when: '5 months ago', color: '#1976D2', text: 'I’ve worked with a number of marketing agencies over the years, but MD Media has genuinely exceeded my expectations.' },
  { name: 'Dexterprise', meta: '9 reviews', when: '6 months ago', color: '#F57C00', text: 'Have been working with these guys for a long time across multiple projects demanding different things and they’ve gone above and beyond on each and every project.' },
]

function GoogleG() {
  return (
    <svg viewBox="0 0 48 48" width="16" height="16" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  )
}

export default function Reviews2027() {
  return (
    <section className="reviews" id="reviews">
      <div className="wrap">
        <div className="sec-head">
          <div>
            <div className="eyebrow">Client reviews</div>
            <h2>What our clients say.</h2>
          </div>
          <p className="rv-src"><GoogleG /> Reviews from our Google listing</p>
        </div>
        <div className="rv-grid">
          {REVIEWS.map(r => (
            <figure className="rv" key={r.name}>
              <blockquote>{r.text}</blockquote>
              <figcaption>
                <span className="rv-av" style={{ background: r.color }} aria-hidden>{r.name[0]}</span>
                <span className="rv-who"><b>{r.name}</b><small>{r.meta} · {r.when}</small></span>
                <span className="rv-g" title="Google review"><GoogleG /></span>
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
    </section>
  )
}
