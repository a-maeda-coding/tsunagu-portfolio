export type ApiErrorResponse = {
  error: {
    code: string;
    message: string;
  };
};

export type ApiResult<T> = {
  data: T;
  requestId: string | null;
};
