import { notFound } from 'next/navigation'
import EditTest from './EditTest'

export default function Page() {
  if (process.env.NODE_ENV === 'production') notFound()
  return <EditTest />
}
