import {renderShell} from './shell'
export const dynamic='force-dynamic'
export async function GET(request: Request){
  return new Response(await renderShell(request),{
    headers:{'content-type':'text/html; charset=utf-8','cache-control':'private, no-store'}
  })
}
