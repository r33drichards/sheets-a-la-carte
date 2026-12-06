module Sheet (Sheet, Cell(..), Mode(..), empty, set, rebuild, snapshot, render, rows, cols, key) where

import Control.Applicative ((<|>))
import Control.Monad.Trans.Class (lift)
import Control.Monad.Trans.State.Strict
import Data.Char (isAsciiUpper, isDigit, isSpace, ord, toUpper)
import Data.Foldable (traverse_)
import Data.List (dropWhileEnd, foldl', intercalate)
import qualified Data.Map.Strict as M
import qualified Data.Set as S
import Numeric (showHex)
import Text.ParserCombinators.ReadP (ReadP, between, char, chainl1, eof, munch, munch1, readP_to_S, readS_to_P, satisfy, skipSpaces)
import Text.Read (readMaybe)

type Key = String
data Value = Blank | Number Double | Text String | Logical Bool | Err String deriving (Eq, Show)
data Expr = Lit Value | Ref Key | Binary Char Expr Expr | Indirect Expr | If Expr Expr Expr deriving Show
data Mode = Input | Ran | Reused deriving (Eq, Show)
data Cell = Cell { raw :: String, value :: Value, dependencies :: [(Key, Value)], mode :: Mode } deriving Show
data Sheet = Sheet (M.Map Key String) (M.Map Key Cell) [Key]
rows, cols :: Int
rows = 1048576
cols = 16384
key :: Int -> Int -> Key
key r c = column (c + 1) ++ show (r + 1)
  where
    column 0 = ""
    column n = let (q, m) = (n - 1) `divMod` 26
               in column q ++ [toEnum (ord 'A' + m)]
empty :: Sheet
empty = Sheet M.empty M.empty []
set :: Key -> String -> Sheet -> Sheet
set k s (Sheet inputs old order) = Sheet (if null s then M.delete k inputs else M.insert k (take 512 s) inputs) old order
snapshot :: Sheet -> M.Map Key Cell
snapshot (Sheet _ cells _) = cells

validKey :: Key -> Bool
validKey k =
  let (letters, digits) = span isAsciiUpper k
      col = foldl' (\n c -> n * 26 + ord c - ord 'A' + 1) 0 letters
  in not (null letters) && length letters <= 3 && col <= cols &&
     not (null digits) && length digits <= 7 && head digits /= '0' &&
     all (\c -> c >= '0' && c <= '9') digits &&
     maybe False (<=rows) (readMaybe digits :: Maybe Int)

display :: Value -> String
display Blank = ""
display (Number n)
  | abs n < 1.0e16 && n == fromInteger (round n) = show (round n :: Integer)
  | otherwise = show n
display (Text s) = s
display (Logical b) = if b then "TRUE" else "FALSE"
display (Err s) = s

number :: Double -> Value
number x | isNaN x || isInfinite x = Err "#NUM!"
         | otherwise = Number x

numeric :: Value -> Maybe Double
numeric Blank = Just 0
numeric (Number x) = Just x
numeric _ = Nothing

binary :: Char -> Value -> Value -> Value
binary _ e@(Err _) _ = e
binary _ _ e@(Err _) = e
binary '&' a b = Text (take 4096 (display a ++ display b))
binary '=' a b = Logical (a == b)
binary op a b = case (numeric a, numeric b) of
  (Just x, Just y) -> case op of
    '+' -> number (x+y)
    '-' -> number (x-y)
    '*' -> number (x*y)
    '/' -> if y == 0 then Err "#DIV/0!" else number (x/y)
    _ -> Err "#VALUE!"
  _ -> Err "#VALUE!"

-- The formula is a task. Its only view of the sheet is the scheduler's fetch.
-- IF and INDIRECT choose the next fetch from a value obtained at runtime.
eval :: Monad m => (Key -> m Value) -> Expr -> m Value
eval _ (Lit v) = pure v
eval fetch (Ref k) = fetch k
eval fetch (Binary op a b) = binary op <$> eval fetch a <*> eval fetch b
eval fetch (Indirect e) = do
  v <- eval fetch e
  case v of
    Text k | validKey (map toUpper k) -> fetch (map toUpper k)
    Err msg -> pure (Err msg)
    _ -> pure (Err "#REF!")
eval fetch (If cond yes no) = do
  v <- eval fetch cond
  case v of
    Logical b -> eval fetch (if b then yes else no)
    Number n -> eval fetch (if n /= 0 then yes else no)
    Blank -> eval fetch no
    Err msg -> pure (Err msg)
    _ -> pure (Err "#VALUE!")

trim :: String -> String
trim = dropWhileEnd isSpace . dropWhile isSpace

tok :: ReadP a -> ReadP a
tok p = p <* skipSpaces

parse :: String -> Maybe Expr
parse s = case readP_to_S (skipSpaces *> expr <* eof) s of
  [] -> Nothing
  xs -> Just (fst (last xs))
  where
    expr = cat `chainl1` op ['=']
    cat = add `chainl1` op ['&']
    add = times `chainl1` op "+-"
    times = atom `chainl1` op "*/"
    op cs = Binary <$> tok (satisfy (`elem` cs))
    atom = between (tok (char '(')) (tok (char ')')) expr
      <|> (Binary '-' (Lit (Number 0)) <$> (tok (char '-') *> atom))
      <|> (Lit . number <$> tok (readS_to_P reads))
      <|> (Lit . Text <$> tok (between (char '"') (char '"') (munch (/= '"'))))
      <|> named
    named = do
      name <- tok (map toUpper <$> munch1 (\c -> isAsciiUpper (toUpper c)))
      case name of
        "IF" -> between (tok (char '(')) (tok (char ')')) $
          If <$> expr <*> (tok (char ',') *> expr) <*> (tok (char ',') *> expr)
        "INDIRECT" -> Indirect <$> between (tok (char '(')) (tok (char ')')) expr
        "HYERROR" -> between (tok (char '(')) (tok (char ')')) (pure (Lit (Err "#HY!")))
        "TRUE" -> pure (Lit (Logical True))
        "FALSE" -> pure (Lit (Logical False))
        _ -> do
          ds <- tok (munch1 isDigit)
          pure (Ref (name ++ ds))

literal :: String -> Value
literal ('\'':s) = Text s
literal s = case trim s of
  "" -> Blank
  x -> case readMaybe x of
    Just d -> number d
    _ | map toUpper x == "TRUE" -> Logical True
      | map toUpper x == "FALSE" -> Logical False
      | otherwise -> Text s

type Build = State (M.Map Key Cell, [Key])

rebuild :: Sheet -> Sheet
rebuild (Sheet inputs previous _) =
  let (_, (cells, order)) = runState (traverse_ (visit S.empty) keys) (M.empty, [])
  in Sheet inputs cells (reverse order)
  where
    keys = M.keys inputs
    visit :: S.Set Key -> Key -> Build Value
    visit active k
      | not (validKey k) = pure (Err "#REF!")
      | S.member k active = pure (Err "#CYCLE!")
      | otherwise = do
          (done, _) <- get
          case M.lookup k done of
            Just cell -> pure (value cell)
            Nothing -> do
              let source = M.findWithDefault "" k inputs
                  depend = visit (S.insert k active)
                  reusable = case M.lookup k previous of
                    Just old | raw old == source, mode old /= Input, value old /= Err "#CYCLE!" -> Just old
                    _ -> Nothing
              cell <- case trim source of
                '=':body -> do
                  hit <- maybe (pure False) (matches depend . dependencies) reusable
                  case (hit, reusable) of
                    (True, Just old) -> pure old {mode = Reused}
                    _ -> case parse body of
                      Nothing -> pure (Cell source (Err "#PARSE!") [] Ran)
                      Just expr -> do
                        (v, seen) <- runStateT (eval (record depend) expr) []
                        pure (Cell source v (unique (reverse seen)) Ran)
                _ -> pure (Cell source (literal source) [] Input)
              modify' (\(m, order) -> (M.insert k cell m, if mode cell == Ran then k:order else order))
              pure (value cell)
    -- Validate the previous fetches in their original order. If the guard for
    -- IF or the address for INDIRECT changed, do not visit the old branch first.
    matches _ [] = pure True
    matches fetch ((dep, old):rest) = do
      current <- fetch dep
      if current == old then matches fetch rest else pure False
    record fetch dep = do
      v <- lift (fetch dep)
      modify' ((dep, v):)
      pure v
    unique = reverse . fst . foldl' keep ([], S.empty)
    keep (acc, seen) pair@(k, _) | S.member k seen = (acc, seen)
                                | otherwise = (pair:acc, S.insert k seen)

json :: String -> String
json s = '"' : concatMap escape s ++ "\""
  where
    escape '"' = "\\\""
    escape '\\' = "\\\\"
    escape c | ord c < 32 = let h = showHex (ord c) "" in "\\u" ++ replicate (4-length h) '0' ++ h
             | otherwise = [c]

render :: Sheet -> String
render (Sheet _ cells order) = "{\"cells\":{" ++ intercalate "," (map row (M.toList cells)) ++
    "},\"rebuilt\":[" ++ intercalate "," (map json order) ++ "]}"
  where
    kind Blank = "blank"
    kind (Number _) = "number"
    kind (Logical _) = "boolean"
    kind _ = "text"
    row (k, c) = json k ++ ":{\"raw\":" ++ json (raw c) ++ ",\"value\":" ++ json (display (value c)) ++
      ",\"mode\":" ++ json (show (mode c)) ++ ",\"error\":" ++ (case value c of Err _ -> "true"; _ -> "false") ++
      ",\"kind\":" ++ json (kind (value c)) ++
      ",\"deps\":[" ++ intercalate "," ["{\"key\":" ++ json d ++ ",\"value\":" ++ json (display v) ++ "}" | (d,v) <- dependencies c] ++ "]}"
