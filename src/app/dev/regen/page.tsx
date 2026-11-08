import { notFound } from 'next/navigation'
import RegenTest from './RegenTest'

export default function Page() {
  if (process.env.NODE_ENV === 'production') notFound()
  return <RegenTest />
}
