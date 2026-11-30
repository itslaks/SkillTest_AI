import { NextRequest, NextResponse } from 'next/server'

/** Send legacy coding-assessment URLs to the passwordless SkillTest portal
 * before the old Employee/Manager layouts can apply their separate auth flow.
 */
export function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname

  if (pathname === '/employee/coding-tests' || pathname.startsWith('/employee/coding-tests/')) {
    return NextResponse.redirect(new URL('/candidate', request.url))
  }

  if (pathname === '/manager/coding-tests' || pathname.startsWith('/manager/coding-tests/')) {
    return NextResponse.redirect(new URL('/admin/challenges', request.url))
  }

  return NextResponse.next()
}

export const config = {
  matcher: ['/employee/coding-tests/:path*', '/manager/coding-tests/:path*'],
}
