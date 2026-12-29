export type SupplierName = 'Supplier A' | 'Supplier B';

export interface Hotel {
  hotelId: string;
  name: string;
  price: number;
}

export type HotelWithSupplier = Hotel & { supplier: SupplierName };

export interface SearchRequest {
  city: string;
  checkIn: string;
  checkOut: string;
  searchId?: string;
  workflowId?: string;
}

export interface SupplierResult {
  supplier: SupplierName;
  hotels: Hotel[];
}

export type SupplierSettled =
  | { supplier: SupplierName; ok: true; hotels: Hotel[] }
  | { supplier: SupplierName; ok: false; timedOut: boolean; error: string };

export interface SupplierSummary {
  supplier: SupplierName;
  status: 'OK' | 'EMPTY' | 'TIMEOUT' | 'FAILED';
  hotelCount: number;
  lowestPrice?: number;
  message?: string;
}

export type ComparisonOutcome =
  | {
      status: 'SUCCESS';
      hotel: HotelWithSupplier;
      warnings: string[];
      supplierSummaries: SupplierSummary[];
    }
  | {
      status: 'EMPTY';
      message: 'No hotels found';
      warnings: string[];
      supplierSummaries: SupplierSummary[];
    }
  | {
      status: 'ERROR';
      error: string;
      details: string[];
      supplierSummaries: SupplierSummary[];
    };
