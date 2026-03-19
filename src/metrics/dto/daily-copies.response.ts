
export class DailyCopiesPointDto {
  date!: string;

  count!: number;
}

export class DailyCopiesResponseDto {
  items!: DailyCopiesPointDto[];
}
