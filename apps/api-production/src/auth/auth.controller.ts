import {
  Body, Controller, Get, Headers, HttpCode, Post, Req, Res, UnauthorizedException, UseGuards
} from '@nestjs/common';
import { Request, Response } from 'express';
import { CurrentUser, AuthenticatedUser, AuthenticatedRequest } from '../common/http/current-user.decorator.js';
import { SessionGuard } from '../common/http/session.guard.js';
import { AuthService, AuthMeta } from './auth.service.js';
import { LoginDto, NativeRefreshDto, RegisterDto } from './auth.dto.js';

function authMeta(request: Request, client: string): AuthMeta {
  return {
    client: client === 'mobile' ? 'mobile' : 'web',
    userAgent: request.headers['user-agent'],
    ip: request.ip
  };
}

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  private deliverSession(
    response: Response,
    client: string,
    result: { user: unknown; token: string; expiresAt: Date },
    statusCode: number
  ) {
    if (client === 'mobile') {
      return response.status(statusCode).json({ user: result.user, accessToken: result.token, expiresAt: result.expiresAt });
    }
    const secure = process.env.COOKIE_SECURE === 'true' || (process.env.COOKIE_SECURE === undefined && process.env.NODE_ENV === 'production');
    response.cookie('useme_session', result.token, {
      httpOnly: true,
      secure,
      sameSite: 'lax',
      path: '/',
      expires: result.expiresAt,
      maxAge: Math.max(0, result.expiresAt.getTime() - Date.now())
    });
    return response.status(statusCode).json({ user: result.user, expiresAt: result.expiresAt });
  }

  @Post('register')
  async register(
    @Body() body: RegisterDto,
    @Req() request: Request,
    @Res() response: Response,
    @Headers('x-useme-client') client = 'web'
  ) {
    const result = await this.auth.register(body, authMeta(request, client));
    return this.deliverSession(response, client, result, 201);
  }

  @Post('login')
  @HttpCode(200)
  async login(
    @Body() body: LoginDto,
    @Req() request: Request,
    @Res() response: Response,
    @Headers('x-useme-client') client = 'web'
  ) {
    const result = await this.auth.login(body, authMeta(request, client));
    return this.deliverSession(response, client, result, 200);
  }

  @Post('native/register')
  async registerNative(@Body() body: RegisterDto, @Req() request: Request, @Res() response: Response) {
    const result = await this.auth.registerNative(body, authMeta(request, 'mobile'));
    return response.status(201).json({ user: result.user, tokens: result.tokens });
  }

  @Post('native/login')
  @HttpCode(200)
  async loginNative(@Body() body: LoginDto, @Req() request: Request, @Res() response: Response) {
    const result = await this.auth.loginNative(body, authMeta(request, 'mobile'));
    return response.status(200).json({ user: result.user, tokens: result.tokens });
  }

  @Post('native/refresh')
  @HttpCode(200)
  async refreshNative(@Body() body: NativeRefreshDto) {
    const tokens = await this.auth.refreshNative(body.refreshToken);
    if (!tokens) throw new UnauthorizedException('Native refresh token is invalid or expired. Sign in again.');
    return { tokens };
  }

  @Post('native/logout')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async logoutNative(@CurrentUser() user: AuthenticatedUser) {
    await this.auth.logout(user.sessionId);
    return { success: true };
  }

  @Post('logout')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async logout(
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: AuthenticatedRequest,
    @Res() response: Response,
    @Headers('x-useme-client') client = 'web'
  ) {
    await this.auth.logout(user.sessionId);
    if (client !== 'mobile') response.clearCookie('useme_session', { httpOnly: true, secure: process.env.COOKIE_SECURE === 'true' || (process.env.COOKIE_SECURE === undefined && process.env.NODE_ENV === 'production'), sameSite: 'lax', path: '/' });
    return response.json({ success: true });
  }

  @Get('/me')
  @UseGuards(SessionGuard)
  async me(@CurrentUser() user: AuthenticatedUser) {
    return { user: await this.auth.me(user.userId) };
  }
}
