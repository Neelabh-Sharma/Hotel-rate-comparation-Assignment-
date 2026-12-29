export type SupplierName = 'Supplier A' | 'Supplier B';

export interface HotelWithSupplier {
  hotelId: string;
  name: string;
  price: number;
  supplier: SupplierName;
}

export interface SupplierSummary {
  supplier: SupplierName;
  status: 'OK' | 'EMPTY' | 'TIMEOUT' | 'FAILED';
  hotelCount: number;
  lowestPrice?: number;
  message?: string;
}

export interface SearchParams {
  city: string;
  checkIn: string;
  checkOut: string;
}

export type SearchResponse =
  | {
      status: 'SUCCESS';
      hotel: HotelWithSupplier;
      warnings: string[];
      supplierSummaries: SupplierSummary[];
      workflowId?: string;
    }
  | {
      status: 'EMPTY';
      message: 'No hotels found';
      warnings: string[];
      supplierSummaries: SupplierSummary[];
      workflowId?: string;
    }
  | {
      status: 'CANCELLED';
      message: string;
      workflowId?: string;
    }
  | {
      status: 'ERROR';
      error: string;
      details?: string[];
      supplierSummaries?: SupplierSummary[];
      workflowId?: string;
    };

export type SearchStatus =
  | 'idle'
  | 'loading'
  | 'success'
  | 'empty'
  | 'cancelled'
  | 'error';
