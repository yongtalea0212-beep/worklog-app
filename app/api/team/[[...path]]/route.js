// app/api/team/[[...path]]/route.js — StayScape Team REST API.
// All routing/permission logic lives in app/lib/team/api.js.
import { handler } from '../../../lib/team/server'
import { route } from '../../../lib/team/api'

export const maxDuration = 60

function make(method) {
  return handler(async (request, { params }) => {
    const { path = [] } = await params
    return route(method, path, request, new URL(request.url))
  })
}
export const GET = make('GET')
export const POST = make('POST')
export const PATCH = make('PATCH')
export const DELETE = make('DELETE')
