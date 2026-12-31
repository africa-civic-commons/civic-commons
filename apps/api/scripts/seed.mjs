// Seeds published starter courses. Safe to re-run: courses whose title already exists are skipped.
// Usage: pnpm --filter api db:seed
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import pg from 'pg';

for (const file of ['.env', '../web/.env']) {
  try {
    process.loadEnvFile(file);
  } catch {}
}

// Quiz questions hold the answers, so they stay out of git. The file maps each course title to its questions.
const QUESTIONS = 'scripts/seed-questions.local.json';
const questions = existsSync(QUESTIONS) ? JSON.parse(readFileSync(QUESTIONS, 'utf8')) : {};

const COURSES = [
  {
    title: 'Who Owns Ghana’s Minerals?',
    code: 'CM-101',
    pillar: 'critical_minerals',
    is_starter: true,
    summary: 'Mineral rights, licences and the role of the state, in plain language with real cases.',
    objective:
      'Explain who owns minerals in Ghana, how mining rights are granted, and where communities can have a say.',
    modules: [
      {
        title: 'Minerals belong to the people',
        lessons: [
          {
            title: 'What the Constitution says',
            content:
              '## Vested in the President, in trust for the people\n\nArticle 257(6) of the 1992 Constitution says every mineral in its natural state in Ghana is the property of the Republic and is **vested in the President on behalf of, and in trust for, the people of Ghana**.\n\nThis means:\n\n- Owning the land does not mean owning the gold under it.\n- Anyone who mines needs a right granted by the state.\n- The state must manage minerals for the benefit of all Ghanaians.',
          },
          {
            title: 'The Minerals and Mining Act, 2006 (Act 703)',
            video_url: 'https://www.youtube.com/watch?v=SiC2pXtbidg',
            minutes: 42,
            content:
              '## The main mining law\n\nAct 703 sets out how mineral rights are granted, renewed and cancelled. The **Minerals Commission** advises the Minister and monitors the sector.\n\nKey rights under the Act:\n\n- **Reconnaissance licence**: an early search over a wide area.\n- **Prospecting licence**: detailed exploration to prove a deposit.\n- **Mining lease**: the right to extract and sell minerals.\n- **Small-scale mining licence**: reserved for Ghanaians, for smaller areas.',
          },
        ],
      },
      {
        title: 'Communities and mining rights',
        lessons: [
          {
            title: 'Landowners, compensation and resettlement',
            content:
              '## When a mine arrives\n\nLandowners and lawful occupiers affected by mining are entitled to **compensation** for disturbance, lost crops and lost land use. Where people must move, the company must plan **resettlement** with them.\n\nAsk: who negotiated the compensation rates, and were they published?',
          },
          {
            title: 'Where to raise a concern',
            content:
              '## Your options\n\n- Your **District Assembly** and Assembly Member.\n- The **Minerals Commission** district or regional office.\n- The **Environmental Protection Agency** for pollution.\n- **CHRAJ** for abuse of power or rights violations.\n\nWrite down dates, names and photos. A clear record makes a complaint much harder to ignore.',
          },
        ],
      },
    ],
  },
  {
    title: 'Tracking Mineral Royalties to Your District',
    code: 'CM-201',
    pillar: 'critical_minerals',
    summary:
      'Follow the money from the mine gate to the district: royalties, the Mineral Development Fund and what you can ask for.',
    objective: 'Trace how mining royalties are shared and find out what your district received.',
    modules: [
      {
        title: 'Where royalties go',
        lessons: [
          {
            title: 'What a royalty is',
            content:
              '## A payment for taking a shared resource\n\nA **royalty** is a percentage of the value of minerals produced, paid to the state. It is separate from corporate income tax and is due even when a mine makes no profit.',
          },
          {
            title: 'The Mineral Development Fund',
            video_url: 'https://www.youtube.com/watch?v=hL388wSq9vI',
            content:
              '## Act 912\n\nThe **Minerals Development Fund Act, 2016 (Act 912)** sets aside a share of mineral royalties for mining areas. Part goes to District Assemblies, traditional authorities and stools in mining communities, and part supports local development projects.\n\nAsk your District Assembly what it received and what it was spent on.',
          },
        ],
      },
      {
        title: 'Asking the right questions',
        lessons: [
          {
            title: 'Reading a district budget for mining income',
            content:
              '## Look for these lines\n\n- Mineral royalty receipts\n- Mineral Development Fund transfers\n- Projects listed as funded by mining revenue\n\nCompare what was planned with what was spent in the annual report.',
          },
        ],
      },
    ],
  },
  {
    title: 'Reading the National Budget',
    code: 'PF-101',
    pillar: 'public_finance',
    is_starter: true,
    summary: 'Learn where money comes from, where it goes and how to spot what is missing.',
    objective: 'Read the national budget statement and find the figures that matter to your community.',
    modules: [
      {
        title: 'How the budget works',
        lessons: [
          {
            title: 'The budget cycle',
            content:
              '## Four stages\n\n1. **Preparation**: ministries submit estimates.\n2. **Approval**: the Minister for Finance presents the budget to Parliament, usually in November, and Parliament passes the Appropriation Act.\n3. **Execution**: money is released and spent.\n4. **Audit**: the Auditor-General checks how it was spent and reports to Parliament.',
          },
          {
            title: 'Revenue: where the money comes from',
            video_url: 'https://www.youtube.com/watch?v=yHrofjmJMIs',
            content:
              '## Main sources\n\n- Taxes (income tax, VAT, import duties)\n- Oil and mineral revenues\n- Grants and loans\n\nWatch the gap between revenue and spending: that is the **deficit**, usually covered by borrowing.',
          },
        ],
      },
      {
        title: 'Finding what matters to you',
        lessons: [
          {
            title: 'Spending by sector and district',
            content:
              '## Follow one line\n\nPick one service you use, like a clinic or a school. Find its ministry in the budget, note the allocation, then check next year whether the money was actually released.',
          },
        ],
      },
    ],
  },
  {
    title: 'The Common Fund, Explained',
    code: 'PF-201',
    pillar: 'public_finance',
    summary: 'How the District Assemblies Common Fund is shared and how to check your assembly’s share.',
    objective: 'Explain the DACF formula and check how your assembly used its allocation.',
    modules: [
      {
        title: 'What the DACF is',
        lessons: [
          {
            title: 'A constitutional share of revenue',
            video_url: 'https://www.youtube.com/watch?v=1Gc-X0c5YY0',
            content:
              '## Article 252\n\nThe Constitution requires Parliament to allocate **not less than five percent** of total national revenue to the **District Assemblies Common Fund**. It is shared among assemblies using a formula Parliament approves each year.',
          },
          {
            title: 'The sharing formula',
            content:
              '## What drives your share\n\nThe formula weighs factors such as **need**, **population**, **equalising** and **responsiveness** (how well an assembly raises its own revenue). The weights change, so check the latest approved formula.',
          },
        ],
      },
      {
        title: 'Checking your assembly',
        lessons: [
          {
            title: 'Questions to ask',
            content:
              '## At a town hall or by letter\n\n- How much DACF did we receive this year, and when?\n- Which projects did it fund?\n- How much was deducted at source, and for what?',
          },
        ],
      },
    ],
  },
  {
    title: 'Your District Assembly, Explained',
    code: 'SG-101',
    pillar: 'subnational_governance',
    summary: 'Who runs your district, what they decide and how you can take part.',
    objective: 'Name the parts of local government in Ghana and how citizens can influence them.',
    modules: [
      {
        title: 'How local government is organised',
        lessons: [
          {
            title: 'The Local Governance Act, 2016 (Act 936)',
            content:
              '## Three levels\n\nAct 936 sets up **Metropolitan, Municipal and District Assemblies** (MMDAs). Below them sit sub-metropolitan, urban, town, zonal and area councils, and **Unit Committees** closest to the community.',
          },
          {
            title: 'Who is in the Assembly',
            video_url: 'https://www.youtube.com/watch?v=yg9ag39rls8',
            minutes: 27,
            content:
              '## Members\n\n- **Assembly Members** elected by each electoral area.\n- Members appointed by the President in consultation with traditional authorities and interest groups.\n- The **District Chief Executive** (DCE).\n- The Member(s) of Parliament for the area, without voting rights.\n\nThe **Presiding Member** chairs Assembly meetings.',
          },
        ],
      },
      {
        title: 'Taking part',
        lessons: [
          {
            title: 'Meetings, plans and fee-fixing',
            content:
              '## Ways in\n\n- Attend public hearings on the **Medium-Term Development Plan** and budget.\n- Comment on the **fee-fixing resolution** before market tolls and permits change.\n- Meet your Assembly Member before Assembly sessions.',
          },
        ],
      },
    ],
  },
  {
    title: 'How Unit Committees Work',
    code: 'SG-102',
    pillar: 'subnational_governance',
    summary: 'The smallest unit of local government, and the easiest one to get involved in.',
    objective: 'Describe what a Unit Committee does and how to work with yours.',
    modules: [
      {
        title: 'The basics',
        lessons: [
          {
            title: 'What a Unit Committee is for',
            content:
              '## Close to home\n\nUnit Committees help with **public education**, **sanitation**, **community projects** and **revenue mobilisation** in their area, and carry community concerns up to the Assembly.',
          },
          {
            title: 'Working with your committee',
            content:
              '## Practical steps\n\n- Find out who your Unit Committee members are.\n- Ask when and where they meet.\n- Bring one clear issue with evidence, not a long list.',
          },
        ],
      },
    ],
  },
  {
    title: 'Reading an Environmental Impact Statement',
    code: 'CE-101',
    pillar: 'climate_environment',
    is_starter: true,
    summary: 'What an EIA covers, where to find one and how to comment before a project is approved.',
    objective: 'Find, read and comment on an environmental impact statement for a project near you.',
    modules: [
      {
        title: 'The EIA process',
        lessons: [
          {
            title: 'Why EIAs exist',
            video_url: 'https://www.youtube.com/watch?v=Kc_cbmVaZ40',
            minutes: 13,
            content:
              '## Look before you dig\n\nUnder the **Environmental Assessment Regulations, 1999 (LI 1652)**, many projects, including mines, need **EPA** approval before they start. Large ones must produce an **Environmental Impact Statement** (EIS) that predicts effects on water, land, air and people.',
          },
          {
            title: 'Public hearings',
            content:
              '## Your chance to speak\n\nFor significant projects the EPA can hold **public hearings** in affected communities. The draft EIS should be available to read beforehand, often at the District Assembly.',
          },
        ],
      },
      {
        title: 'Reading the statement',
        lessons: [
          {
            title: 'Five sections to read first',
            content:
              '## Start here\n\n1. Project description and location map\n2. Baseline: water, land and livelihoods today\n3. Predicted impacts\n4. Mitigation measures and who pays\n5. Monitoring plan and reporting dates\n\nIf mitigation has no budget or no named owner, ask why.',
          },
        ],
      },
    ],
  },
  {
    title: 'Asking for Information That Counts',
    code: 'AI-101',
    pillar: 'access_to_information',
    summary: 'Write a Right to Information request and follow up when no one replies.',
    objective: 'Write an RTI request, track the deadline and appeal if it is refused.',
    modules: [
      {
        title: 'Your right to know',
        lessons: [
          {
            title: 'The Right to Information Act, 2019 (Act 989)',
            content:
              '## Information belongs to the public\n\nAct 989 gives every person the right to request information held by public institutions, and some private bodies that use public money. Institutions must name an **information officer** to handle requests.',
          },
          {
            title: 'Writing a request that gets answered',
            content:
              '## Be specific\n\n- Name the document or data you want.\n- Give a date range.\n- Say how you want it (copy, email, inspection).\n- Keep a dated copy of your request.\n\nInstitutions generally have **14 days** to respond, which can be extended in some cases.',
          },
        ],
      },
      {
        title: 'When the answer is no',
        lessons: [
          {
            title: 'Reviews and appeals',
            content:
              '## Next steps\n\n1. Ask the head of the institution for an **internal review**.\n2. If still refused, apply to the **Right to Information Commission**.\n3. As a last resort, go to the High Court.\n\nKeep every letter and note every date.',
          },
        ],
      },
    ],
  },
];

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  await client.query('begin');
  let added = 0;
  for (const c of COURSES) {
    const { rowCount } = await client.query('select 1 from courses where title = $1', [c.title]);
    if (rowCount) continue;
    const courseId = randomUUID();
    let order = 1;
    let minutes = 0;
    const lessons = [];
    c.modules.forEach((m, mi) => {
      const moduleId = randomUUID();
      lessons.push(['module', moduleId, m.title, mi + 1]);
      for (const l of m.lessons) {
        const duration = Math.max(l.minutes ?? 0, 8 + ((order * 3) % 7));
        minutes += duration;
        lessons.push(['lesson', randomUUID(), l, moduleId, order++, duration]);
      }
    });
    await client.query(
      `insert into courses (id, created_by, title, code, pillar, summary, objective, language, duration_minutes,
         status, is_starter, pass_mark, scope)
       values ($1, 'Africa Civic Commons', $2, $3, $4, $5, $6, 'English', $7, 'published', $8, 70, 'general')`,
      [courseId, c.title, c.code, c.pillar, c.summary, c.objective, minutes, !!c.is_starter],
    );
    for (const row of lessons) {
      if (row[0] === 'module') {
        await client.query('insert into modules (id, course_id, title, "order") values ($1, $2, $3, $4)', [
          row[1],
          courseId,
          row[2],
          row[3],
        ]);
      } else {
        const [, id, l, moduleId, ord, duration] = row;
        await client.query(
          `insert into lessons (id, course_id, module_id, title, "order", content, duration_minutes, video_url)
           values ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [id, courseId, moduleId, l.title, ord, l.content, duration, l.video_url ?? null],
        );
      }
    }
    if (questions[c.title]?.length)
      await client.query('insert into quizzes (id, course_id, title, questions) values ($1, $2, $3, $4)', [
        randomUUID(),
        courseId,
        `${c.title} Final Quiz`,
        JSON.stringify(questions[c.title]),
      ]);
    else
      console.warn(`No quiz for "${c.title}": add its questions to ${QUESTIONS}, or in the course editor.`);
    added++;
  }
  await client.query('commit');
  console.log(`Seeded ${added} course(s); ${COURSES.length - added} already existed.`);
} catch (e) {
  await client.query('rollback');
  throw e;
} finally {
  await client.end();
}
