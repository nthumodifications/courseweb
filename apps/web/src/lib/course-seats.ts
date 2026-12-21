// Course details show reserved seats separately, without deducting them from availability.
export const remainingSeats = ({
  capacity,
  enrolled,
}: {
  capacity: number | null;
  enrolled: number;
}) => (capacity != null && capacity > 0 ? capacity - enrolled : null);
