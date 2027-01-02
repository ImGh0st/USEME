import {
  Body, Controller, ForbiddenException, Get, Header, Headers, HttpCode, Post, Req, Res, UseGuards
} from '@nestjs/common';
import { Request, Response } from 'express';
import { CurrentUser, AuthenticatedUser, AuthenticatedRequest } from '../common/http/current-user.decorator.js';
import { SessionGuard } from '../common/http/session.guard.js';
import { AuthService, AuthMeta } from './auth.service.js';
import { LoginDto, RegisterDto, RefreshDto } from './auth.dto.js';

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
    result: { user: unknown; token: string; expiresAt: Date; refreshToken?: string; refreshExpiresAt?: Date },
    statusCode: number
  ) {
    if (client === 'mobile') {
      return response.status(statusCode).json({
        user: result.user,
        accessToken: result.token,
        expiresAt: result.expiresAt,
        ...(result.refreshToken ? { refreshToken: result.refreshToken, refreshExpiresAt: result.refreshExpiresAt } : {})
      });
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

  private deliverNativeSession(
    response: Response,
    result: { user: unknown; token: string; expiresAt: Date; refreshToken?: string; refreshExpiresAt?: Date },
    statusCode: number
  ) {
    if (!result.refreshToken || !result.refreshExpiresAt) {
      throw new Error('Native authentication did not issue a refresh-token family.');
    }
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Pragma', 'no-cache');
    return response.status(statusCode).json({
      user: result.user,
      tokens: {
        accessToken: result.token,
        refreshToken: result.refreshToken,
        tokenType: 'Bearer',
        accessExpiresAt: result.expiresAt,
        refreshExpiresAt: result.refreshExpiresAt
      }
    });
  }

  private assertNativeClient(client: string): void {
    if (client !== 'mobile') {
      throw new ForbiddenException('Native authentication endpoints are only available to mobile clients.');
    }
  }

  @Post('native/register')
  async registerNative(
    @Body() body: RegisterDto,
    @Req() request: Request,
    @Res() response: Response,
    @Headers('x-useme-client') client = 'web'
  ) {
    this.assertNativeClient(client);
    const result = await this.auth.register(body, authMeta(request, 'mobile'));
    return this.deliverNativeSession(response, result, 201);
  }

  @Post('native/login')
  @HttpCode(200)
  async loginNative(
    @Body() body: LoginDto,
    @Req() request: Request,
    @Res() response: Response,
    @Headers('x-useme-client') client = 'web'
  ) {
    this.assertNativeClient(client);
    const result = await this.auth.login(body, authMeta(request, 'mobile'));
    return this.deliverNativeSession(response, result, 200);
  }

  @Post('native/refresh')
  @HttpCode(200)
  async refreshNative(
    @Body() body: RefreshDto,
    @Res() response: Response,
    @Headers('x-useme-client') client = 'web'
  ) {
    this.assertNativeClient(client);
    const result = await this.auth.refreshNative(body.refreshToken);
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Pragma', 'no-cache');
    return response.status(200).json({
      user: result.user,
      tokens: {
        accessToken: result.token,
        refreshToken: result.refreshToken,
        tokenType: 'Bearer',
        accessExpiresAt: result.expiresAt,
        refreshExpiresAt: result.refreshExpiresAt
      }
    });
  }

  @Post('native/logout')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async logoutNative(
    @CurrentUser() user: AuthenticatedUser,
    @Headers('x-useme-client') client = 'web'
  ) {
    this.assertNativeClient(client);
    await this.auth.logout(user.sessionId);
    return { success: true };
  }

  @Header('Cache-Control', 'no-store')
  @Header('Pragma', 'no-cache')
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

  @Header('Cache-Control', 'no-store')
  @Header('Pragma', 'no-cache')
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

  @Header('Cache-Control', 'no-store')
  @Header('Pragma', 'no-cache')
  @Post('refresh')
  @HttpCode(200)
  async refresh(
    @Body() body: RefreshDto,
    @Headers('x-useme-client') client = 'web'
  ) {
    if (client !== 'mobile') {
      throw new ForbiddenException('Native refresh tokens are only accepted by mobile clients.');
    }
    const result = await this.auth.refreshNative(body.refreshToken);
    return {
      user: result.user,
      accessToken: result.token,
      expiresAt: result.expiresAt,
      refreshToken: result.refreshToken,
      refreshExpiresAt: result.refreshExpiresAt
    };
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
