// The step box's own checks for driver, date and time (enterprise hardening:
// code-level checks run before anything is sent). Field names match the inputs.

import { problems, rules, type FieldProblem } from '../../lib/fieldRules.ts'

export type TypedAddress = { street: string; city: string; state: string; zip: string }

export type InlineScheduleValues = {
  /** False while the rental agreement holds the driver (159). */
  driverNeeded: boolean
  driver: string
  date: string
  time: string
  /** The order has no street and city on file. */
  missingAddress: boolean
  /** The address typed in the step, when the order has none on file. */
  address: TypedAddress | null
}

const NO_ADDRESS = 'Add the street and city before assigning a driver.'

function addressProblems(a: TypedAddress): (FieldProblem | null)[] {
  return [
    rules.required(a.street, 'street', 'Enter the street.'),
    rules.required(a.city, 'city', 'Enter the city.'),
    rules.state(a.state, 'state'),
    rules.zip(a.zip, 'zip'),
  ]
}

export function inlineScheduleProblems(v: InlineScheduleValues): FieldProblem[] {
  return problems(
    v.driverNeeded && rules.required(v.driver, 'driver', 'Choose a driver.'),
    rules.required(v.date, 'date', 'Choose a date.'),
    rules.required(v.time, 'time', 'Choose a time.'),
    ...(v.address ? addressProblems(v.address) : []),
    v.driverNeeded && Boolean(v.driver) && v.missingAddress && !v.address && rules.form(NO_ADDRESS),
  )
}
