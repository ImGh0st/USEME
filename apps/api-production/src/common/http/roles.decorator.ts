import { SetMetadata } from '@nestjs/common';

export const REQUIRED_ROLES = 'useme:required-roles';
export const Roles = (...roles: string[]) => SetMetadata(REQUIRED_ROLES, roles);
