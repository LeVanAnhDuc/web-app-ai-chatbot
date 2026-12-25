import { IsIn, IsOptional } from 'class-validator';

export class TimeQueryDto {
  @IsOptional()
  @IsIn(['utc', 'vn'])
  tz?: string;
}
