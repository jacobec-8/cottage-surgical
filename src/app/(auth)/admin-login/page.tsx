import Login from '../../../screens/Login'
import { isHouseSigninEnabled } from '../../../lib/houseSignin/config'
import { houseSigninMessage } from '../../../lib/houseSignin/messages'

// Rendered per request: whether single sign-on is offered depends on the
// server's settings, and a failed attempt returns here with ?sso=<code>.
export default async function AdminLoginPage({ searchParams }: { searchParams: Promise<{ sso?: string | string[] }> }) {
  const { sso } = await searchParams
  return <Login singleSignOn={isHouseSigninEnabled()} notice={houseSigninMessage(sso)} />
}
