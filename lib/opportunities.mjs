
import {create} from './model.mjs';

const catalog = [
  {
    id: 'funded-internships',
    title: 'Funded international internships',
    description: 'Research internships abroad with stipend, travel or accommodation funding.',
    category: 'Career',
    interval_minutes: 1440,
    query: 'Find newly opened fully or substantially funded international research and technology internships accessible to Indian B.Tech CSE students graduating in 2027. Require an official application link, eligibility and deadline. Clearly state what expenses are covered.'
  },
  {
    id: 'funded-masters',
    title: 'Funded masters programmes',
    description: 'Scholarships and affordable international masters opportunities for 2027.',
    category: 'Education',
    interval_minutes: 1440,
    query: 'Find newly opened applications for funded or low-cost international computer science masters programmes and scholarships for Indian students graduating in 2027. Verify official eligibility, funding, application deadline and application link.'
  },
  {
    id: 'graduate-tech-jobs',
    title: 'Graduate technology jobs',
    description: 'Software, SQL and ServiceNow graduate openings in India.',
    category: 'Career',
    interval_minutes: 1440,
    query: 'Find newly opened graduate or entry level software engineering, SQL developer and ServiceNow developer positions in India that accept 2027 CSE graduates. Require official employer application links and verify eligibility.'
  },
  {
    id: 'hyderabad-hackathons',
    title: 'Hyderabad hackathons and tech events',
    description: 'Open registrations for coding events, hackathons and workshops.',
    category: 'Education',
    interval_minutes: 1440,
    query: 'Find upcoming hackathons, coding competitions and technology workshops in Hyderabad with currently open registrations. Verify the organiser, event date and official registration link.'
  },
  {
    id: 'hyderabad-concerts',
    title: 'Hyderabad concert announcements',
    description: 'New concert dates and confirmed ticket sales.',
    category: 'Concerts',
    interval_minutes: 720,
    query: 'Find newly confirmed upcoming major concerts in Hyderabad with an announcement from the organiser or an official ticketing platform. Provide confirmed dates and ticket availability or sale opening dates only if explicitly stated.'
  }
];

function existing(d,p) {
  return d.reminders.find(r =>
    r.kind === 'tracker' &&
    (
      r.opportunity_id === p.id ||
      r.query === p.query ||
      r.title === p.title
    )
  );
}

export function opportunityCatalog(d) {
  return catalog.map(p => {
    const r = existing(d,p);

    return {
      id: p.id,
      title: p.title,
      description: p.description,
      category: p.category,
      interval_minutes: p.interval_minutes,
      status: r?.status || 'available'
    };
  });
}

export function activateOpportunity(d,id,t=Date.now()) {
  const p = catalog.find(p => p.id === id);

  if (!p) {
    throw Error('Unknown opportunity.');
  }

  const old = existing(d,p);

  if (old) {
    return {
      id: old.id,
      existing: true,
      status: old.status
    };
  }

  const r = create(d,{
    title: p.title,
    query: p.query,
    kind: 'tracker',
    category: p.category,
    priority: 'Normal',
    interval_minutes: p.interval_minutes,
    source_url: ''
  },t);

  r.opportunity_id = p.id;

  return {
    id: r.id,
    existing: false,
    status: r.status
  };
}
