import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class AddWorkerSkillDto {
  @IsString()
  @MaxLength(64)
  categoryId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  skillName?: string;

  @IsOptional()
  @IsIn(['BASIC', 'INTERMEDIATE', 'ADVANCED', 'EXPERT'])
  proficiency?: string;
}

export class WorkerAvailabilityDto {
  @IsIn(['AVAILABLE', 'BUSY', 'OFFLINE'])
  availability!: 'AVAILABLE' | 'BUSY' | 'OFFLINE';

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(80)
  experienceYears?: number;
}
