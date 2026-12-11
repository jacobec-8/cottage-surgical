import DriverSheets from '../../../../screens/delivery/sheet/DriverSheets'
import { requireStaffModule } from '../../../../lib/staffAccessServer'

// Staff only: drivers are sent back to their own list.
export default async function DeliverySheetPage() {
  await requireStaffModule('delivery')
  return <DriverSheets />
}
