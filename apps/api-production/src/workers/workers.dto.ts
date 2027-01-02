import { ArrayMaxSize, ArrayUnique, IsArray, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';

export class AddWorkerSkillDto {
  @IsUUID()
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


export class UpdateWorkerProfileDto {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  headline!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  bio?: string;

  @IsInt()
  @Min(0)
  @Max(80)
  experienceYears!: number;

  @IsArray()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  categoryIds!: string[];
}
