{-# LANGUAGE ForeignFunctionInterface #-}
module Bridge where

import Data.IORef
import Data.Word (Word8)
import qualified Data.ByteString as BS
import qualified Data.Text as T
import qualified Data.Text.Encoding as T
import Foreign (Ptr, castPtr, plusPtr)
import Foreign.C.Types (CInt(..))
import Foreign.Marshal.Alloc (free, mallocBytes)
import Foreign.Marshal.Utils (copyBytes)
import System.IO.Unsafe (unsafePerformIO)
import Sheet

{-# NOINLINE workbook #-}
workbook :: IORef Sheet
workbook = unsafePerformIO (newIORef empty)

foreign export ccall sheet_reset :: IO ()
sheet_reset :: IO ()
sheet_reset = writeIORef workbook empty

foreign export ccall sheet_alloc :: CInt -> IO (Ptr Word8)
sheet_alloc :: CInt -> IO (Ptr Word8)
sheet_alloc n = mallocBytes (fromIntegral n)

foreign export ccall sheet_free :: Ptr Word8 -> IO ()
sheet_free :: Ptr Word8 -> IO ()
sheet_free = free

foreign export ccall sheet_put :: CInt -> CInt -> Ptr Word8 -> CInt -> IO ()
sheet_put :: CInt -> CInt -> Ptr Word8 -> CInt -> IO ()
sheet_put r c ptr n
  | r < 0 || c < 0 || r >= fromIntegral rows || c >= fromIntegral cols || n < 0 || n > 2048 = pure ()
  | otherwise = do
      bytes <- BS.packCStringLen (castPtr ptr, fromIntegral n)
      case T.decodeUtf8' bytes of
        Left _ -> pure ()
        Right s -> modifyIORef' workbook (set (key (fromIntegral r) (fromIntegral c)) (T.unpack s))

foreign export ccall sheet_rebuild :: IO (Ptr Word8)
sheet_rebuild :: IO (Ptr Word8)
sheet_rebuild = do
  s <- atomicModifyIORef' workbook (\old -> let new = rebuild old in (new,new))
  let bytes = T.encodeUtf8 (T.pack (render s))
  BS.useAsCStringLen bytes $ \(p,n) -> do
    result <- mallocBytes (n + 1)
    copyBytes result (castPtr p) n
    -- useAsCStringLen does not promise a nul terminator.
    BS.useAsCString (BS.singleton 0) $ \nul -> copyBytes (result `plus` n) (castPtr nul) 1
    pure result
  where plus = plusPtr
