// All theory content, bundled at build time. Labs and lessons are loaded separately, on demand.
import topics from './data/topics.json'

const files = (glob) => Object.values(glob)
const STAGES = { locala: 0, judeteana: 1, nationala: 2 }

export const papers = files(import.meta.glob('./data/papers/*.json', { eager: true, import: 'default' }))
  .sort((a, b) => b.year - a.year || STAGES[b.stage] - STAGES[a.stage])
export const bank = files(import.meta.glob('./data/bank/*.json', { eager: true, import: 'default' })).flatMap((b) => b.questions)
export const pastQuestions = papers.flatMap((p) => p.questions)
export const allQuestions = [...bank, ...pastQuestions]
export const byId = new Map(allQuestions.map((q) => [q.id, q]))
export const paperById = new Map(papers.map((p) => [p.id, p]))
export { topics }
export const topicById = new Map(topics.map((t) => [t.id, t]))
