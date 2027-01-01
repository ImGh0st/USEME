import { Controller, Get, Headers, Patch, Query, UseGuards } from '@nestjs/common';
import { CurrentUser, AuthenticatedUser } from '../common/http/current-user.decorator.js';
import { SessionGuard } from '../common/http/session.guard.js';
import { AccountsService } from './accounts.service.js';
import { RegionalPreferencesDto } from './preferences.dto.js';
import { Body } from '@nestjs/common';

@Controller()
export class AccountsController {
  constructor(private readonly accounts: AccountsService) {}

  @Get('global-markets/capabilities')
  capabilities() {
    return { capabilities: this.accounts.capabilities() };
  }

  @Get('global-markets/currencies')
  currencies(@Query('locale') locale = 'en-IN') {
    try {
      return {
        locale,
        currencies: this.accounts.listCurrencies(locale),
        exchangeRates: { configured: false, provider: 'UNCONFIGURED' }
      };
    } catch (error) {
      throw error;
    }
  }

  @Get('me/preferences')
  @UseGuards(SessionGuard)
  async getPreferences(@CurrentUser() user: AuthenticatedUser) {
    return { preferences: await this.accounts.getPreferences(user.userId) };
  }

  @Patch('me/preferences')
  @UseGuards(SessionGuard)
  async updatePreferences(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: RegionalPreferencesDto
  ) {
    return { preferences: await this.accounts.updatePreferences(user.userId, body) };
  }
}
