import { notFound } from 'next/navigation'
import SegTest from './SegTest'

export default function Page() {
  if (process.env.NODE_ENV === 'production') notFound()
  return <SegTest />
}
