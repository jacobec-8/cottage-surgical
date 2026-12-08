import { redirect } from 'next/navigation'

// New requests now sit under the Requests tab of Orders; keep old links and bookmarks working.
export default function RequestsPage() {
  redirect('/orders?filter=requests')
}
