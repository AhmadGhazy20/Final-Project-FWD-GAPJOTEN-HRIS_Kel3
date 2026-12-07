<?php

use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Route;

Route::get('/', function (): JsonResponse {
    return response()->json([
        'success' => true,
        'service' => 'GAPJOTEN HRIS API',
        'status' => 'running',
    ]);
});
